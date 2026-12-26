import type { DatabaseSync, SQLInputValue } from 'node:sqlite';

export function strParam(v: string | string[] | undefined): string {
  return Array.isArray(v) ? String(v[0] ?? '') : String(v ?? '');
}

export function sqlVal(v: unknown): SQLInputValue {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return v;
  return String(v);
}

export function qRun(db: DatabaseSync, sql: string, ...params: unknown[]) {
  return db.prepare(sql).run(...params.map(sqlVal));
}

export function qGet<T = Record<string, unknown>>(db: DatabaseSync, sql: string, ...params: unknown[]): T | undefined {
  return db.prepare(sql).get(...params.map(sqlVal)) as T | undefined;
}

export function qAll<T = Record<string, unknown>>(db: DatabaseSync, sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...params.map(sqlVal)) as T[];
}
