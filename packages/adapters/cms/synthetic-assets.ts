import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { privateRoot } from '../../contracts/private.ts';
import { RecordStore } from './record-store.ts';
import type { AssetAccess, AssetSource, Connection, NativeAsset } from './provider.ts';

function store(c: Connection) {
  return new RecordStore(join(privateRoot(), 'synthetic', c.name, 'media.sqlite'));
}
function key(s: AssetSource) {
  return JSON.stringify([s.scope, s.locale, s.digest, s.sourceId, s.revision]);
}
export const syntheticAssets: AssetAccess = {
  async lookup(c, source) {
    const db = store(c);
    try {
      return db.read<NativeAsset>('lookup/' + key(source)) ?? null;
    } finally {
      db.close();
    }
  },
  async import(c, source, bytes) {
    const db = store(c);
    try {
      return db.transaction(() => {
        const id = key(source);
        const existing = db.read<NativeAsset>('lookup/' + id);
        if (existing) return existing;
        if (createHash('sha256').update(bytes).digest('hex') !== source.digest)
          throw new Error('Source bytes no longer match the immutable import intent.');
        const receipt = {
          ...source,
          target: c.name,
          provider: c.provider,
          nativeId: randomUUID(),
          nativeRevision: randomUUID(),
        };
        db.set('bytes/' + receipt.nativeId, Buffer.from(bytes).toString('base64'));
        db.set('asset/' + receipt.nativeId, receipt);
        db.set('lookup/' + id, receipt);
        return receipt;
      });
    } finally {
      db.close();
    }
  },
  async read(c, id) {
    const db = store(c);
    try {
      const record = db.read<NativeAsset>('asset/' + id);
      if (!record) return null;
      const bytes = db.read<string>('bytes/' + id);
      if (
        typeof bytes !== 'string' ||
        !isDeepStrictEqual(
          record.digest,
          createHash('sha256').update(Buffer.from(bytes, 'base64')).digest('hex'),
        )
      )
        throw new Error('Native asset bytes differ from their recorded digest.');
      return record;
    } finally {
      db.close();
    }
  },
};
