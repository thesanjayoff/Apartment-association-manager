import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  buildReversalPayload,
  computeFlatBalancePaise,
  computeSummaryFinances,
  computeTrialBalance,
  formatINR,
  parseRupeesToPaise,
  type LedgerEvent,
} from '../shared/modules/ledger.js';
import { openDatabase } from '../server/db.js';
import { appendLedgerEvent, reverseLedgerEvent, verifyLedgerHashChain } from '../server/ledgerService.js';
import { appendAuditLog, verifyAuditChain } from '../server/audit.js';
import { encryptBuffer, decryptBuffer } from '../server/crypto.js';

describe('Append-only Ledger (Integer Paise & Property-Based Tests)', () => {
  it('parses INR amounts accurately to integer paise with zero floating-point drift', () => {
    expect(parseRupeesToPaise('0.10') + parseRupeesToPaise('0.20')).toBe(30);
    expect(parseRupeesToPaise('₹3,480.50')).toBe(348050);
    expect(parseRupeesToPaise(15000)).toBe(1500000);
    expect(formatINR(348050)).toBe('₹3,480.50');
    expect(formatINR(348000)).toBe('₹3,480');
  });

  it('maintains balanced double-entry and exact reversal restoration for arbitrary event sequences', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            kind: fc.constantFrom('charge', 'payment', 'expense'),
            amountPaise: fc.integer({ min: 1, max: 5000000 }),
            flatId: fc.constantFrom('flat_1', 'flat_2', 'flat_3'),
          }),
          { minLength: 1, maxLength: 60 }
        ),
        (ops) => {
          const events: LedgerEvent[] = [];
          for (let i = 0; i < ops.length; i++) {
            const op = ops[i];
            const ev: LedgerEvent = {
              id: `e_${i}`,
              associationId: 'a1',
              seq: i + 1,
              entryType: op.kind,
              debitAccount: op.kind === 'charge' ? '1100' : op.kind === 'payment' ? '1020' : '5010',
              creditAccount: op.kind === 'charge' ? '4010' : op.kind === 'payment' ? '1100' : '1020',
              amountPaise: op.amountPaise,
              fund: 'general',
              flatId: op.kind === 'expense' ? null : op.flatId,
              period: '2026-12',
              occurredAt: '2026-12-01',
              recordedAt: '2026-12-01T00:00:00Z',
              recordedBy: 'u1',
              approvedBy: null,
              referenceType: null,
              referenceId: null,
              reversesEventId: null,
              resolutionId: null,
              description: `${op.kind} ${i}`,
              reason: null,
              prevHash: 'GENESIS',
              hash: 'H',
            };
            events.push(ev);
          }

          const tb = computeTrialBalance(events);
          expect(tb.isBalanced).toBe(true);
          expect(tb.totalDebitPaise).toBe(tb.totalCreditPaise);

          const summary = computeSummaryFinances(events);
          expect(summary.surplusPaise).toBe(summary.totalIncomePaise - summary.totalExpensePaise);

          // Reverse the first event and confirm flat balance matches events without it
          const target = events[0];
          const balBeforeAll = target.flatId ? computeFlatBalancePaise(events, target.flatId) : 0;
          const withoutFirst = target.flatId ? computeFlatBalancePaise(events.slice(1), target.flatId) : 0;
          const rev = buildReversalPayload(target, 'u1', 'Test correction', '2026-12-02');
          events.push({
            ...target,
            ...rev,
            id: 'e_rev',
            seq: events.length + 1,
            approvedBy: null,
            referenceType: null,
            referenceId: null,
            resolutionId: null,
            recordedAt: '2026-12-02T00:00:00Z',
            prevHash: 'H',
            hash: 'HR',
          });
          if (target.flatId) {
            expect(computeFlatBalancePaise(events, target.flatId)).toBe(withoutFirst);
            expect(computeFlatBalancePaise(events.slice(0, -1), target.flatId)).toBe(balBeforeAll);
          }
          expect(computeTrialBalance(events).isBalanced).toBe(true);
        }
      ),
      { numRuns: 50 }
    );
  });

  it('physically blocks UPDATE/DELETE via SQLite triggers and verifies hash chains', () => {
    const db = openDatabase(':memory:');
    db.prepare(`INSERT INTO associations (id, name, created_at) VALUES ('a1', 'Test', '2026-01-01')`).run();
    const ev1 = appendLedgerEvent(db, {
      associationId: 'a1', entryType: 'charge', debitAccount: '1100', creditAccount: '4010',
      amountPaise: 300000, flatId: 'f1', period: '2026-12', occurredAt: '2026-12-01', recordedBy: 'u1',
      description: 'Dec Maint',
    });
    expect(() => db.prepare('UPDATE ledger_events SET amount_paise = 100 WHERE id = ?').run(ev1.id)).toThrow();
    expect(() => db.prepare('DELETE FROM ledger_events WHERE id = ?').run(ev1.id)).toThrow();

    const rev = reverseLedgerEvent(db, 'a1', ev1.id, 'u1', 'Duplicate bill');
    expect(rev.reversesEventId).toBe(ev1.id);
    expect(() => reverseLedgerEvent(db, 'a1', ev1.id, 'u1', 'Again')).toThrow();

    expect(verifyLedgerHashChain(db, 'a1')).toEqual({ valid: true, count: 2 });

    appendAuditLog(db, { associationId: 'a1', action: 'test.one', summary: 'First' });
    appendAuditLog(db, { associationId: 'a1', action: 'test.two', summary: 'Second' });
    expect(verifyAuditChain(db, 'a1')).toEqual({ valid: true, count: 2 });
    db.close();
  });

  it('prevents posting into locked periods and encrypts/decrypts backups cleanly', () => {
    const db = openDatabase(':memory:');
    db.prepare(`INSERT INTO associations (id, name, created_at) VALUES ('a1', 'Test', '2026-01-01')`).run();
    db.prepare(`INSERT INTO period_locks (id, association_id, period_label, locked_from, locked_to, locked_by, locked_at) VALUES ('l1', 'a1', 'FY25', '2025-04-01', '2026-03-31', 'u1', '2026-04-01')`).run();
    expect(() =>
      appendLedgerEvent(db, {
        associationId: 'a1', entryType: 'expense', debitAccount: '5010', creditAccount: '1020',
        amountPaise: 10000, occurredAt: '2026-02-15', recordedBy: 'u1', description: 'Backdated',
      })
    ).toThrow(/locked/);
    db.close();

    const plain = Buffer.from(JSON.stringify({ secret: 'கணக்கு', amount: 12345 }));
    const enc = encryptBuffer(plain);
    expect(enc.equals(plain)).toBe(false);
    expect(decryptBuffer(enc).toString('utf-8')).toBe(plain.toString('utf-8'));
  });
});
