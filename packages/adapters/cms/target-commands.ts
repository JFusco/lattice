import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { enrollTarget } from './targets.ts';
import { commonFields } from './provider.ts';
import { builtinProviders } from './providers.ts';
import { planConnectionRegistration } from './registry.ts';

async function guidedEnrollment(name?: string, chosenProvider?: string) {
  if (!stdin.isTTY) throw new Error('Use target connect NAME --stdin for noninteractive enrollment.');
  const prompt = createInterface({ input: stdin, output: stdout });
  try {
    const requested =
      chosenProvider ||
      (
        await prompt.question(
          'Provider [' +
            builtinProviders
              .list()
              .map((p) => [p.id, ...(p.aliases ?? [])].join('/'))
              .join(', ') +
            '] ',
        )
      ).trim() ||
      'sitecoreai';
    const provider = builtinProviders.provider(requested);
    const selected = name || (await prompt.question('Connection name ')).trim();
    if (provider.fixture) return provider.fixture(selected);
    const record: Record<string, unknown> = { name: selected, provider: provider.id };
    for (const key of [...provider.fields, ...commonFields])
      record[key] = (await prompt.question(key + ' ')).trim();
    const credentials: Record<string, string> = {};
    for (const role of provider.credentials)
      credentials[role] = (await prompt.question(role + ' reference (env:NAME or keychain:service) ')).trim();
    return { ...record, credentials };
  } finally {
    prompt.close();
  }
}

export async function targetCommands(args: string[]) {
  const [verb, name, option, ...extra] = args;
  if (verb === 'connect') {
    const parsed = parseArgs({
      args: args.slice(1),
      allowPositionals: true,
      strict: true,
      options: { provider: { type: 'string' }, stdin: { type: 'boolean' }, synthetic: { type: 'boolean' } },
    });
    if (
      parsed.positionals.length > 1 ||
      (parsed.values.synthetic && (parsed.values.provider || parsed.values.stdin))
    )
      throw new Error('Choose one enrollment provider and one connection name.');
    const name = parsed.positionals[0];
    const specified = parsed.values.synthetic ? 'synthetic' : parsed.values.provider;
    const provider = specified ? builtinProviders.provider(specified) : null;
    let input: unknown;
    if (parsed.values.stdin) {
      if (!name) throw new Error('Connection name required for noninteractive enrollment.');
      let raw = '';
      for await (const chunk of stdin) {
        raw += chunk;
        if (raw.length > 32768) throw new Error('Target enrollment exceeds 32 KiB.');
      }
      const value = JSON.parse(raw);
      if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error('Expected target enrollment JSON.');
      if (value.name !== undefined && value.name !== name) throw new Error('Connection name mismatch.');
      if (provider && value.provider !== undefined && builtinProviders.provider(value.provider) !== provider)
        throw new Error('Requested provider differs from enrollment JSON.');
      input = { ...value, name, provider: provider?.id ?? value.provider };
    } else if (name && provider?.fixture) input = provider.fixture(name);
    else input = await guidedEnrollment(name, provider?.id);
    const result = enrollTarget(input);
    console.log(JSON.stringify(result, null, 2));
    return result;
  }
  if (verb === 'test' && name && !option) {
    const { requestTargetTest } = await import('../../../apps/worker/run-commands.ts');
    const result = await requestTargetTest(name);
    console.log(JSON.stringify(result, null, 2));
    return result;
  }
  if (name && option && !extra.length && (verb === 'plan-registration' || verb === 'check-registration')) {
    const result =
      verb === 'plan-registration'
        ? await planConnectionRegistration(name, option)
        : await (await import('../../../apps/worker/run-commands.ts')).requestRegistrationCheck(name, option);
    console.log(JSON.stringify(result, null, 2));
    return result;
  }
  if (verb === 'providers') {
    const providers = builtinProviders.list().map((p) => ({
      id: p.id,
      label: p.label,
      aliases: p.aliases ?? [],
      fields: [...p.fields, ...commonFields],
      credentials: p.credentials,
      operations: {
        registration: !!p.register,
        compose: !!p.prepare,
        deliver: !!p.deliver,
        assets: !!p.assets,
      },
    }));
    console.log(JSON.stringify(providers, null, 2));
    return providers;
  }
  if (verb === 'import-asset' && name && option && extra.length === 4) {
    const [sourceId, revision, locale, scope] = extra;
    const digest = await (
      await import('./assets.ts')
    ).freezeAsset(name, option, { sourceId, revision, locale, scope });
    const result = await (
      await import('../../../apps/worker/run-commands.ts')
    ).requestAssetOperation('asset-import', name, digest);
    console.log(JSON.stringify(result, null, 2));
    return result;
  }
  if (verb === 'lookup-asset' && name && option && !extra.length) {
    const result = await (
      await import('../../../apps/worker/run-commands.ts')
    ).requestAssetOperation('asset-lookup', name, option);
    console.log(JSON.stringify(result, null, 2));
    return result;
  }
  throw new Error(
    'Usage: lattice target connect [NAME] [--provider ID] [--stdin|--synthetic] | target test NAME | target plan-registration NAME MANIFEST | target check-registration NAME DIGEST | target providers | target import-asset NAME FILE SOURCE REVISION LOCALE SCOPE | target lookup-asset NAME INTENT-DIGEST',
  );
}
