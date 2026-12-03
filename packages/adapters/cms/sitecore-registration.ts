import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { privateRoot, safeId } from '../../contracts/private.ts';
import { readNativeTarget } from './targets.ts';
import type { RegistrationGrant } from './provider.ts';
import { accessToken, clientPair, workerCredential } from './worker-access.ts';
import { providerRead } from './http.ts';
import { environmentIdentity } from './sitecore.ts';
import { checkRegistration } from './provisioner.ts';
import { RecordStore } from './record-store.ts';

type Setting = { name: string; value: string };
type PlanOp = {
  kind: string;
  targetPath?: string;
  fieldPath?: string;
  set?: { variables: { input: { fields: Setting[] } } };
  always?: { variables: { input: { fields: Setting[] } } };
};
type Field = { name: string; type: string; title: string; path: string; section: string };
type Definition = { template: string; rendering: string; bindings: Setting[]; fields: Field[] };
type Query = (document: string, variables: Record<string, unknown>) => Promise<Record<string, unknown>>;
const renderingTemplate = '/sitecore/templates/Foundation/JavaScript Services/Json Rendering';
const normalized = (value: unknown) =>
  String(value ?? '')
    .replace(/[{}-]/g, '')
    .toLowerCase();
const guid = (value: unknown) => /^[0-9a-f]{32}$/.test(normalized(value));
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export function definitionFromPlan(plan: { ops: PlanOp[] }): Definition {
  const supported = [
    'resolveSystemItems',
    'preflightDependencies',
    'ensureTemplate',
    'ensureTemplateFields',
    'configureField',
    'ensureRendering',
    'setRenderingBindings',
  ];
  if (!Array.isArray(plan.ops) || plan.ops.some((op) => !supported.includes(op.kind)))
    throw new Error('Manifest needs separately qualified registration operations.');
  function single(kind: string) {
    const matches = plan.ops.filter((op) => op.kind === kind);
    if (matches.length !== 1) throw new Error('Expected one ' + kind + ' operation.');
    return matches[0];
  }
  const template = single('ensureTemplate').targetPath,
    rendering = single('ensureRendering').targetPath;
  const bindings = single('setRenderingBindings').always?.variables.input.fields;
  if (
    !template?.startsWith('/sitecore/templates/Project/') ||
    !rendering?.startsWith('/sitecore/layout/Renderings/Project/') ||
    !bindings?.length ||
    bindings.some((f) => !['componentName', 'Datasource Template', 'Datasource Location'].includes(f.name)) ||
    !bindings.some((f) => f.name === 'Datasource Template' && f.value === template)
  )
    throw new Error('Expected the reviewed project-local datasource template and rendering bindings.');
  const fields = plan.ops
    .filter((op) => op.kind === 'configureField')
    .map((op) => {
      const path = op.fieldPath,
        settings = op.set?.variables.input.fields;
      const type = settings?.find((f) => f.name === 'Type')?.value,
        title = settings?.find((f) => f.name === 'Title')?.value;
      if (
        !path?.startsWith(template + '/') ||
        !type ||
        !title ||
        settings?.some((f) => !['Title', 'Type'].includes(f.name))
      )
        throw new Error('Field configuration is outside the qualified contract.');
      const [section, name, ...extra] = path.slice(template.length + 1).split('/');
      if (!section || !name || extra.length) throw new Error('Invalid template field path.');
      return { path, name, type, title, section };
    });
  if (!fields.length) throw new Error('Expected at least one reviewed editable field.');
  return { template, rendering, fields, bindings };
}

type Item = { itemId: string; path: string; template: { templateId: string }; [key: string]: unknown };
async function item(query: Query, path: string, names: string[] = []) {
  const selection = names
    .map((name, i) => 'f' + i + ':field(name:' + JSON.stringify(name) + '){value}')
    .join(' ');
  const data = await query(
    'query Definition($path:String!){item(where:{database:"master",language:"en",path:$path}){itemId path template{templateId} ' +
      selection +
      '}}',
    { path },
  );
  if (!Object.hasOwn(data, 'item')) throw new Error('Authoring omitted the expected item result.');
  const value = data.item as Item | null;
  if (value && (value.path !== path || !guid(value.itemId)))
    throw new Error('Expected native item identity missing at ' + path + '.');
  return value;
}
async function ownedFields(def: Definition, id: string, query: Query) {
  const data = await query(
    'query Owner($id:ID!){itemTemplate(where:{database:"master",templateId:$id}){templateId ownFields(first:500){pageInfo{hasNextPage} nodes{templateFieldId name type}}}}',
    { id },
  );
  const owner = data.itemTemplate as {
    templateId: string;
    ownFields: {
      pageInfo: { hasNextPage: boolean };
      nodes: { templateFieldId: string; name: string; type: string }[];
    };
  } | null;
  if (
    !owner ||
    normalized(owner.templateId) !== normalized(id) ||
    owner.ownFields?.pageInfo?.hasNextPage !== false ||
    owner.ownFields.nodes.length !== def.fields.length
  )
    throw new Error('Native template or complete field inventory differs from the manifest.');
  const fields = [];
  for (const spec of def.fields) {
    const record = await item(query, spec.path, ['Title']);
    if (
      !record ||
      !owner.ownFields.nodes.some(
        (f) =>
          normalized(f.templateFieldId) === normalized(record.itemId) &&
          f.name === spec.name &&
          f.type === spec.type,
      )
    )
      throw new Error('Native field does not belong to the expected datasource template.');
    fields.push({ id: record.itemId, spec, title: (record.f0 as { value?: string } | null)?.value ?? '' });
  }
  return fields;
}
type Submission = { intent: unknown; id?: string };
export async function applyDefinition(
  def: Definition,
  grant: RegistrationGrant,
  environment: string,
  query: Query,
  ledger: RecordStore,
) {
  const root = JSON.stringify([environment, def.template, def.rendering]);
  const key = (stage: string) => root + '/' + stage;
  const previous = ledger.read<{ grant: RegistrationGrant }>(root);
  if (
    previous &&
    (previous.grant.manifestDigest !== grant.manifestDigest || previous.grant.planDigest !== grant.planDigest)
  )
    throw new Error('A different manifest has a reservation on this definition.');
  async function submit(
    stage: string,
    document: string,
    variables: Record<string, unknown>,
    idFrom: (response: Record<string, unknown>) => unknown,
  ) {
    const record = ledger.read<Submission>(key(stage));
    if (record?.id) return record.id;
    ledger.transaction(() => {
      if (ledger.read(key(stage)))
        throw new Error('Unacknowledged ' + stage + ' submission requires native reconciliation.');
      ledger.set(key(stage), { intent: variables });
    });
    const result = await query(document, variables);
    const id = idFrom(result);
    if (typeof id !== 'string' || !guid(id))
      throw new Error('Submission did not return a native ID. Reconciliation required.');
    ledger.set(key(stage), { intent: variables, id });
    return id;
  }

  let template = await item(query, def.template),
    rendering = await item(
      query,
      def.rendering,
      def.bindings.map((f) => f.name),
    );
  if (!previous && Boolean(template) !== Boolean(rendering))
    throw new Error('Partial definition outside this registration requires reconciliation.');
  const ownTemplate = ledger.read<Submission>(key('template'));
  if (ownTemplate && (!template || normalized(ownTemplate.id) !== normalized(template.itemId)))
    throw new Error('Unacknowledged or divergent template needs native reconciliation.');
  const ownRendering = ledger.read<Submission>(key('rendering'));
  if (ownRendering && (!rendering || normalized(ownRendering.id) !== normalized(rendering.itemId)))
    throw new Error('Unacknowledged or divergent rendering needs native reconciliation.');
  if (previous && ((template && !ownTemplate?.id) || (rendering && !ownRendering?.id)))
    throw new Error('Unattributed native definition requires reconciliation.');
  const existed = Boolean(template && rendering);
  const templateParent = await item(query, posix.dirname(def.template)),
    renderingParent = await item(query, posix.dirname(def.rendering)),
    renderingType = await item(query, renderingTemplate);
  if (!templateParent || !renderingParent || !renderingType)
    throw new Error('Native definition dependencies are unresolved.');
  if (!previous && !existed) {
    ledger.transaction(() => {
      if (ledger.read(root)) throw new Error('Another module registration is in progress.');
      ledger.set(root, { grant });
    });
  }
  if (!template) {
    const sections = [...new Set(def.fields.map((f) => f.section))].map((name) => ({
      name,
      fields: def.fields.filter((f) => f.section === name).map((f) => ({ name: f.name, type: f.type })),
    }));
    const id = await submit(
      'template',
      'mutation Definition($input:CreateItemTemplateInput!){createItemTemplate(input:$input){itemTemplate{templateId}}}',
      { input: { parent: templateParent.itemId, name: posix.basename(def.template), sections } },
      (data) =>
        (data.createItemTemplate as { itemTemplate?: { templateId?: string } })?.itemTemplate?.templateId,
    );
    template = await item(query, def.template);
    if (!template || normalized(template.itemId) !== normalized(id))
      throw new Error('Native template creation read-back differs.');
  }
  const fields = await ownedFields(def, template.itemId, query);
  for (const f of fields) {
    if (f.title === f.spec.title) continue;
    if (existed || f.title || (previous && !ownTemplate?.id))
      throw new Error('Existing native field title conflicts with the manifest.');
    const id = await submit(
      'field-' + f.id,
      'mutation FieldTitle($input:UpdateItemInput!){updateItem(input:$input){item{itemId}}}',
      { input: { itemId: f.id, language: 'en', fields: [{ name: 'Title', value: f.spec.title }] } },
      (data) => (data.updateItem as { item?: { itemId?: string } })?.item?.itemId,
    );
    if (normalized(id) !== normalized(f.id))
      throw new Error('Field title write returned a different native ID.');
    const confirmed = await item(query, f.spec.path, ['Title']);
    if (
      !confirmed ||
      normalized(confirmed.itemId) !== normalized(id) ||
      (confirmed.f0 as { value?: string })?.value !== f.spec.title
    )
      throw new Error('Native field title read-back differs.');
  }
  if (!rendering) {
    const id = await submit(
      'rendering',
      'mutation Rendering($input:CreateItemInput!){createItem(input:$input){item{itemId}}}',
      {
        input: {
          parent: renderingParent.itemId,
          name: posix.basename(def.rendering),
          templateId: renderingType.itemId,
          language: 'en',
          fields: def.bindings,
        },
      },
      (data) => (data.createItem as { item?: { itemId?: string } })?.item?.itemId,
    );
    rendering = await item(
      query,
      def.rendering,
      def.bindings.map((f) => f.name),
    );
    if (!rendering || normalized(rendering.itemId) !== normalized(id))
      throw new Error('Native rendering creation read-back differs.');
  }
  if (
    normalized(rendering.template?.templateId) !== normalized(renderingType.itemId) ||
    def.bindings.some((s, i) => (rendering!['f' + i] as { value: string } | null)?.value !== s.value)
  )
    throw new Error('Native rendering template or bindings differ from the manifest.');
  return {
    status: 'verified',
    disposition: existed ? 'existing' : 'registered',
    templateId: template.itemId,
    renderingId: rendering.itemId,
    fields: fields.map((f) => ({ id: f.id, path: f.spec.path, templateId: template!.itemId })),
  };
}

export async function registerSitecoreModule(name: string, grant: RegistrationGrant) {
  for (const value of [grant.approvalDigest, grant.manifestDigest, grant.planDigest])
    if (!/^[a-f0-9]{64}$/.test(value)) throw new Error('Invalid registration grant digest.');
  if (!/^[a-f0-9]{40}$/.test(grant.provisionerRevision) || !grant.principal)
    throw new Error('Incomplete registration grant.');
  safeId(grant.runId);
  const target = readNativeTarget(name, 'sitecoreai');
  if (target.locale !== 'en')
    throw new Error('This definition writer currently supports English authoring metadata.');
  const directory = join(privateRoot(), 'registrations', target.name, grant.manifestDigest);
  const bytes = await readFile(join(directory, 'manifest.json'));
  if (sha(bytes) !== grant.manifestDigest) throw new Error('Manifest differs from the approved bytes.');
  const manifest = JSON.parse(bytes.toString());
  if (
    manifest.slug !== grant.moduleId ||
    manifest.templates?.length !== 1 ||
    manifest.templates[0].role !== 'datasource' ||
    manifest.templates[0].baseTemplates?.length ||
    manifest.templates[0].insertOptions?.length ||
    manifest.templates[0].icon ||
    manifest.templates[0].existing ||
    manifest.templates[0].standardValues ||
    manifest.templates[0].sections?.some((s: { fields: Record<string, unknown>[] }) =>
      s.fields.some((f) => Object.keys(f).some((k) => !['name', 'title', 'sitecoreType'].includes(k))),
    )
  )
    throw new Error('Registration requires one reviewed datasource template and plain field definitions.');
  const pair = clientPair(workerCredential(target, 'authoring'));
  if (pair.clientId !== grant.principal)
    throw new Error('Native authoring principal differs from registration grant.');
  const identity = await environmentIdentity(
    target,
    await accessToken(workerCredential(target, 'deployment'), fetch),
  );
  const checked = await checkRegistration(name, grant.manifestDigest);
  if (checked.planDigest !== grant.planDigest || checked.provisionerRevision !== grant.provisionerRevision)
    throw new Error('Read-only preflight differs from the approved plan or provisioner revision.');
  const plan = await readFile(join(directory, grant.planDigest + '.plan.json'));
  if (sha(plan) !== grant.planDigest) throw new Error('Approved plan changed.');
  const definition = definitionFromPlan(JSON.parse(plan.toString()));
  const token = await accessToken(JSON.stringify(pair), fetch);
  const query: Query = async (query, variables) => {
    const data = await providerRead(identity.host + '/sitecore/api/authoring/graphql/v1', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    if (data.errors || !data.data || typeof data.data !== 'object')
      throw new Error('Native registration request requires reconciliation.');
    return data.data as Record<string, unknown>;
  };
  const ledger = new RecordStore(join(privateRoot(), 'registrations', 'intents.sqlite'));
  try {
    return {
      ...(await applyDefinition(definition, grant, identity.environment, query, ledger)),
      grant,
      identity,
    };
  } finally {
    ledger.close();
  }
}
