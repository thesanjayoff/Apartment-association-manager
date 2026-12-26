import type { DatabaseSync } from 'node:sqlite';
import {
  assertSafePositivePaise,
  buildReversalPayload,
  type FundType,
  type LedgerEntryType,
  type LedgerEvent,
} from '../shared/modules/ledger.js';
import { computeHashChain, generateId } from './crypto.js';

export interface AppendLedgerInput {
  associationId: string;
  entryType: LedgerEntryType;
  debitAccount: string;
  creditAccount: string;
  amountPaise: number;
  fund?: FundType;
  flatId?: string | null;
  period?: string | null;
  occurredAt: string;
  recordedBy: string;
  approvedBy?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  reversesEventId?: string | null;
  resolutionId?: string | null;
  description: string;
  reason?: string | null;
}

export function isDateLocked(db: DatabaseSync, associationId: string, isoDate: string): boolean {
  const row = db
    .prepare(
      `SELECT id FROM period_locks
       WHERE association_id = ? AND ? >= locked_from AND ? <= locked_to LIMIT 1`
    )
    .get(associationId, isoDate.slice(0, 10), isoDate.slice(0, 10)) as { id: string } | undefined;
  return Boolean(row);
}

export function appendLedgerEvent(db: DatabaseSync, input: AppendLedgerInput, allowLockedPeriod = false): LedgerEvent {
  assertSafePositivePaise(input.amountPaise, 'amountPaise');

  if (!allowLockedPeriod && isDateLocked(db, input.associationId, input.occurredAt)) {
    throw new Error(`Period containing ${input.occurredAt} is locked after handover/close.`);
  }

  const last = db
    .prepare('SELECT seq, hash FROM ledger_events WHERE association_id = ? ORDER BY seq DESC LIMIT 1')
    .get(input.associationId) as { seq: number; hash: string } | undefined;

  const seq = (last?.seq ?? 0) + 1;
  const prevHash = last?.hash ?? 'GENESIS';
  const id = generateId('led');
  const recordedAt = new Date().toISOString();
  const fund: FundType = input.fund ?? 'general';

  const hash = computeHashChain(prevHash, {
    id,
    associationId: input.associationId,
    seq,
    entryType: input.entryType,
    debitAccount: input.debitAccount,
    creditAccount: input.creditAccount,
    amountPaise: input.amountPaise,
    fund,
    flatId: input.flatId ?? null,
    period: input.period ?? null,
    occurredAt: input.occurredAt,
    recordedAt,
    recordedBy: input.recordedBy,
    reversesEventId: input.reversesEventId ?? null,
    description: input.description,
    reason: input.reason ?? null,
  });

  db.prepare(
    `INSERT INTO ledger_events (
      id, association_id, seq, entry_type, debit_account, credit_account, amount_paise, fund,
      flat_id, period, occurred_at, recorded_at, recorded_by, approved_by, reference_type,
      reference_id, reverses_event_id, resolution_id, description, reason, prev_hash, hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.associationId,
    seq,
    input.entryType,
    input.debitAccount,
    input.creditAccount,
    input.amountPaise,
    fund,
    input.flatId ?? null,
    input.period ?? null,
    input.occurredAt,
    recordedAt,
    input.recordedBy,
    input.approvedBy ?? null,
    input.referenceType ?? null,
    input.referenceId ?? null,
    input.reversesEventId ?? null,
    input.resolutionId ?? null,
    input.description,
    input.reason ?? null,
    prevHash,
    hash
  );

  return {
    id,
    associationId: input.associationId,
    seq,
    entryType: input.entryType,
    debitAccount: input.debitAccount,
    creditAccount: input.creditAccount,
    amountPaise: input.amountPaise,
    fund,
    flatId: input.flatId ?? null,
    period: input.period ?? null,
    occurredAt: input.occurredAt,
    recordedAt,
    recordedBy: input.recordedBy,
    approvedBy: input.approvedBy ?? null,
    referenceType: input.referenceType ?? null,
    referenceId: input.referenceId ?? null,
    reversesEventId: input.reversesEventId ?? null,
    resolutionId: input.resolutionId ?? null,
    description: input.description,
    reason: input.reason ?? null,
    prevHash,
    hash,
  };
}

export function getLedgerEvents(db: DatabaseSync, associationId: string, flatId?: string): LedgerEvent[] {
  const sql = flatId
    ? `SELECT * FROM ledger_events WHERE association_id = ? AND flat_id = ? ORDER BY seq ASC`
    : `SELECT * FROM ledger_events WHERE association_id = ? ORDER BY seq ASC`;
  const rows = (flatId ? db.prepare(sql).all(associationId, flatId) : db.prepare(sql).all(associationId)) as Array<
    Record<string, unknown>
  >;
  return rows.map(rowToLedgerEvent);
}

export function rowToLedgerEvent(r: Record<string, unknown>): LedgerEvent {
  return {
    id: String(r.id),
    associationId: String(r.association_id),
    seq: Number(r.seq),
    entryType: String(r.entry_type) as LedgerEntryType,
    debitAccount: String(r.debit_account),
    creditAccount: String(r.credit_account),
    amountPaise: Number(r.amount_paise),
    fund: String(r.fund) as FundType,
    flatId: r.flat_id ? String(r.flat_id) : null,
    period: r.period ? String(r.period) : null,
    occurredAt: String(r.occurred_at),
    recordedAt: String(r.recorded_at),
    recordedBy: String(r.recorded_by),
    approvedBy: r.approved_by ? String(r.approved_by) : null,
    referenceType: r.reference_type ? String(r.reference_type) : null,
    referenceId: r.reference_id ? String(r.reference_id) : null,
    reversesEventId: r.reverses_event_id ? String(r.reverses_event_id) : null,
    resolutionId: r.resolution_id ? String(r.resolution_id) : null,
    description: String(r.description),
    reason: r.reason ? String(r.reason) : null,
    prevHash: String(r.prev_hash),
    hash: String(r.hash),
  };
}

export function reverseLedgerEvent(
  db: DatabaseSync,
  associationId: string,
  eventId: string,
  actorId: string,
  reason: string,
  occurredAt?: string
): LedgerEvent {
  const row = db
    .prepare('SELECT * FROM ledger_events WHERE id = ? AND association_id = ?')
    .get(eventId, associationId) as Record<string, unknown> | undefined;
  if (!row) {
    throw new Error('Ledger event not found.');
  }
  const existingRev = db
    .prepare('SELECT id FROM ledger_events WHERE association_id = ? AND reverses_event_id = ?')
    .get(associationId, eventId) as { id: string } | undefined;
  if (existingRev) {
    throw new Error('This ledger entry has already been reversed.');
  }
  const original = rowToLedgerEvent(row);
  const payload = buildReversalPayload(original, actorId, reason, occurredAt || new Date().toISOString().slice(0, 10));
  return appendLedgerEvent(db, {
    ...payload,
    referenceType: 'reversal',
    referenceId: eventId,
  });
}

export function verifyLedgerHashChain(
  db: DatabaseSync,
  associationId: string
): { valid: boolean; count: number; brokenAtSeq?: number; reason?: string } {
  const events = getLedgerEvents(db, associationId);
  let expectedPrev = 'GENESIS';
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.seq !== i + 1) {
      return { valid: false, count: events.length, brokenAtSeq: ev.seq, reason: `Sequence gap at ${ev.seq}` };
    }
    if (ev.prevHash !== expectedPrev) {
      return { valid: false, count: events.length, brokenAtSeq: ev.seq, reason: `prevHash mismatch at seq ${ev.seq}` };
    }
    const recomputed = computeHashChain(ev.prevHash, {
      id: ev.id,
      associationId: ev.associationId,
      seq: ev.seq,
      entryType: ev.entryType,
      debitAccount: ev.debitAccount,
      creditAccount: ev.creditAccount,
      amountPaise: ev.amountPaise,
      fund: ev.fund,
      flatId: ev.flatId,
      period: ev.period,
      occurredAt: ev.occurredAt,
      recordedAt: ev.recordedAt,
      recordedBy: ev.recordedBy,
      reversesEventId: ev.reversesEventId,
      description: ev.description,
      reason: ev.reason,
    });
    if (recomputed !== ev.hash) {
      return { valid: false, count: events.length, brokenAtSeq: ev.seq, reason: `Hash tampered at seq ${ev.seq}` };
    }
    expectedPrev = ev.hash;
  }
  return { valid: true, count: events.length };
}

export function nextReceiptNumber(db: DatabaseSync, associationId: string, fyPrefix = '2026-27'): string {
  const countRow = db
    .prepare('SELECT COUNT(*) as c FROM receipts WHERE association_id = ?')
    .get(associationId) as { c: number };
  const next = (countRow?.c ?? 0) + 1;
  return `KK-${fyPrefix}-${String(next).padStart(4, '0')}`;
}
