import type { DatabaseSync } from 'node:sqlite';
import { computeHashChain, generateId } from './crypto.js';

export function appendAuditLog(
  db: DatabaseSync,
  entry: {
    associationId: string;
    action: string;
    actorId?: string | null;
    actorRole?: string | null;
    entityType?: string | null;
    entityId?: string | null;
    summary: string;
    meta?: Record<string, unknown>;
  }
): { id: string; seq: number; hash: string } {
  const last = db
    .prepare('SELECT seq, hash FROM audit_logs WHERE association_id = ? ORDER BY seq DESC LIMIT 1')
    .get(entry.associationId) as { seq: number; hash: string } | undefined;

  const seq = (last?.seq ?? 0) + 1;
  const prevHash = last?.hash ?? 'GENESIS';
  const id = generateId('aud');
  const createdAt = new Date().toISOString();
  const metaJson = entry.meta ? JSON.stringify(entry.meta) : null;

  const hash = computeHashChain(prevHash, {
    id,
    associationId: entry.associationId,
    seq,
    action: entry.action,
    actorId: entry.actorId ?? null,
    entityType: entry.entityType ?? null,
    entityId: entry.entityId ?? null,
    summary: entry.summary,
    metaJson,
    createdAt,
  });

  db.prepare(
    `INSERT INTO audit_logs
      (id, association_id, seq, action, actor_id, actor_role, entity_type, entity_id, summary, meta_json, created_at, prev_hash, hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    entry.associationId,
    seq,
    entry.action,
    entry.actorId ?? null,
    entry.actorRole ?? null,
    entry.entityType ?? null,
    entry.entityId ?? null,
    entry.summary,
    metaJson,
    createdAt,
    prevHash,
    hash
  );

  return { id, seq, hash };
}

export function verifyAuditChain(
  db: DatabaseSync,
  associationId: string
): { valid: boolean; count: number; brokenAtSeq?: number; reason?: string } {
  const rows = db
    .prepare(
      `SELECT id, association_id, seq, action, actor_id, entity_type, entity_id, summary, meta_json, created_at, prev_hash, hash
       FROM audit_logs WHERE association_id = ? ORDER BY seq ASC`
    )
    .all(associationId) as Array<{
    id: string;
    association_id: string;
    seq: number;
    action: string;
    actor_id: string | null;
    entity_type: string | null;
    entity_id: string | null;
    summary: string;
    meta_json: string | null;
    created_at: string;
    prev_hash: string;
    hash: string;
  }>;

  let expectedPrev = 'GENESIS';
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.seq !== i + 1) {
      return { valid: false, count: rows.length, brokenAtSeq: r.seq, reason: `Sequence gap at ${r.seq}` };
    }
    if (r.prev_hash !== expectedPrev) {
      return { valid: false, count: rows.length, brokenAtSeq: r.seq, reason: `prev_hash mismatch at seq ${r.seq}` };
    }
    const recomputed = computeHashChain(r.prev_hash, {
      id: r.id,
      associationId: r.association_id,
      seq: r.seq,
      action: r.action,
      actorId: r.actor_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      summary: r.summary,
      metaJson: r.meta_json,
      createdAt: r.created_at,
    });
    if (recomputed !== r.hash) {
      return { valid: false, count: rows.length, brokenAtSeq: r.seq, reason: `hash tampered at seq ${r.seq}` };
    }
    expectedPrev = r.hash;
  }

  return { valid: true, count: rows.length };
}
