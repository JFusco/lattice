import { useEffect, useState } from 'react';
import { initialDraft, validateLayout } from './layout';
import type { LayoutDraft, LayoutInventory } from './layout';

interface Session {
  inventory: LayoutInventory;
  runId: string;
  id: string;
  revisions: number[];
}
async function request(url: string, body?: unknown) {
  const res = await fetch(
    url,
    body === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  if (!res.ok) throw Error((await res.json().catch(() => ({}))).error ?? 'Worker is unavailable');
  return res.json();
}
function path(session: Session) {
  return '/runs/' + encodeURIComponent(session.runId) + '/layout-drafts';
}
async function readRevision(session: Session, revision: number): Promise<LayoutDraft> {
  const { draft } = await request(path(session) + '/' + encodeURIComponent(session.id) + '/' + revision);
  validateLayout(session.inventory, draft);
  return draft;
}
export function useReview(offline: LayoutInventory) {
  const [session, setSession] = useState<Session | null>(null);
  const [draft, setDraft] = useState(() => initialDraft(offline));
  const [savedRevision, setSavedRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const inventory = session?.inventory ?? offline;

  useEffect(() => {
    let alive = true;
    if (!location.pathname.startsWith('/builds/')) return;
    (async () => {
      const connected: Session = await request('/layout-session');
      const latest = connected.revisions.at(-1) ?? 0;
      const next = latest ? await readRevision(connected, latest) : initialDraft(connected.inventory);
      if (!alive) return;
      setDraft(next);
      setSavedRevision(latest);
      setSession(connected);
    })().catch((error) => {
      if (alive) setNotice(error.message);
    });
    return () => {
      alive = false;
    };
  }, [offline]);

  function edit(next: LayoutDraft) {
    setDraft(next);
    setSavedRevision(0);
    setNotice('');
  }
  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setNotice('');
    try {
      await action();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Worker is unavailable');
    } finally {
      setBusy(false);
    }
  }
  function save() {
    if (!session) return;
    return perform(async () => {
      const receipt = await request(path(session), {
        draft,
        previousRevision: session.revisions.at(-1) ?? 0,
      });
      setSession({ ...session, revisions: [...session.revisions, receipt.revision] });
      setSavedRevision(receipt.revision);
    });
  }
  function reopen(revision: number) {
    if (!session) return;
    return perform(async () => {
      setDraft(await readRevision(session, revision));
      setSavedRevision(revision);
    });
  }
  function select() {
    if (!session || !savedRevision) return;
    return perform(async () => {
      await request(
        path(session) + '/' + encodeURIComponent(session.id) + '/' + savedRevision + '/select',
        {},
      );
      setNotice('Selected revision ' + savedRevision + ' for delivery.');
    });
  }
  return { draft, inventory, session, edit, save, reopen, select, savedRevision, busy, notice };
}
