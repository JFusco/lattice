import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// Each SQLite file models one durable system. Intent commits and provider writes use independent files.
export class RecordStore {
  database: DatabaseSync;
  constructor(file: string) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    this.database = new DatabaseSync(file);
    this.database.exec(
      'PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,value TEXT NOT NULL)',
    );
  }
  read<T>(key: string): T | undefined {
    const row = this.database.prepare('SELECT value FROM records WHERE id=?').get(key);
    return row ? (JSON.parse(row.value as string) as T) : undefined;
  }
  set(key: string, value: unknown) {
    this.database
      .prepare('INSERT INTO records(id,value) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value')
      .run(key, JSON.stringify(value));
  }
  transaction<T>(action: () => T): T {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      this.database.exec('COMMIT');
      return result;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }
  close() {
    this.database.close();
  }
}
