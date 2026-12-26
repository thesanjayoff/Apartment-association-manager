import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import QRCode from 'qrcode';
import ExcelJS from 'exceljs';
import {
  DEFAULT_CHART_OF_ACCOUNTS,
  EXPENSE_CATEGORY_TO_ACCOUNT,
  computeFlatBalancePaise,
  computeSummaryFinances,
  computeTrialBalance,
  formatINR,
  parseRupeesToPaise,
} from '../../shared/modules/ledger.js';
import { buildCsvDocument, buildUpiUri } from '../../shared/security.js';
import { buildReceiptShareText, formatWhatsAppUrl } from '../../shared/modules/reminders.js';
import { hasPermission } from '../../shared/modules/circles.js';
import { appendAuditLog } from '../audit.js';
import { generateId } from '../crypto.js';
import {
  appendLedgerEvent,
  getLedgerEvents,
  nextReceiptNumber,
  reverseLedgerEvent,
  verifyLedgerHashChain,
} from '../ledgerService.js';
import {
  extractTextFromPdfBuffer,
  parseBankCsv,
  parseBankPdfText,
  suggestFlatMatchForCredit,
} from '../bankParser.js';
import { generateReceiptPdfBuffer, generateSummaryReportPdfBuffer, renderPrintableReceiptHtml } from '../pdf.js';
import { requirePerm } from '../middleware.js';

export function createFinanceRouter(db: DatabaseSync) {
  const router = Router();

  // Summary finances (visible to all residents — aggregate figures only, NO defaulter list)
  router.get('/ledger/summary', requirePerm('finance.summary_read'), (req, res) => {
    const assocId = req.auth!.associationId;
    const events = getLedgerEvents(db, assocId);
    const summary = computeSummaryFinances(events);
    const tb = computeTrialBalance(events);
    const totalBilled = events
      .filter((e) => e.entryType === 'charge')
      .reduce((s, e) => s + e.amountPaise, 0);
    const totalCollected = events
      .filter((e) => e.entryType === 'payment')
      .reduce((s, e) => s + e.amountPaise, 0);
    const collectionRatePct = totalBilled > 0 ? Math.min(100, Math.round((totalCollected / totalBilled) * 1000) / 10) : 0;

    // Monthly series (income vs expense)
    const monthlyMap = new Map<string, { period: string; incomePaise: number; expensePaise: number }>();
    for (const ev of events) {
      const p = ev.period || ev.occurredAt.slice(0, 7);
      if (!p || ev.entryType === 'opening_balance') continue;
      if (!monthlyMap.has(p)) monthlyMap.set(p, { period: p, incomePaise: 0, expensePaise: 0 });
      const row = monthlyMap.get(p)!;
      if (ev.creditAccount.startsWith('4')) row.incomePaise += ev.amountPaise;
      if (ev.debitAccount.startsWith('4')) row.incomePaise -= ev.amountPaise;
      if (ev.debitAccount.startsWith('5')) row.expensePaise += ev.amountPaise;
      if (ev.creditAccount.startsWith('5')) row.expensePaise -= ev.amountPaise;
    }

    const expensesByCategory = Object.entries(summary.expensesByAccount).map(([code, amountPaise]) => {
      const acc = DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === code);
      return {
        code,
        nameEn: acc?.nameEn || code,
        nameTa: acc?.nameTa || code,
        amountPaise,
      };
    });

    res.json({
      ...summary,
      totalBilledPaise: totalBilled,
      totalCollectedPaise: totalCollected,
      collectionRatePct,
      trialBalanceOk: tb.isBalanced,
      totalDebitPaise: tb.totalDebitPaise,
      totalCreditPaise: tb.totalCreditPaise,
      monthlySeries: Array.from(monthlyMap.values()).sort((a, b) => a.period.localeCompare(b.period)),
      expensesByCategory,
      chartOfAccounts: DEFAULT_CHART_OF_ACCOUNTS,
      note: 'Aggregate summary only. Individual dues of other flats are private.',
    });
  });

  // Own flat ledger (strictly scoped to authenticated user's flat!)
  router.get('/ledger/my-flat', requirePerm('finance.own_ledger_read'), (req, res) => {
    const auth = req.auth!;
    if (!auth.flatId) {
      res.json({ flat: null, balancePaise: 0, events: [], receipts: [] });
      return;
    }
    const flat = db.prepare('SELECT id, unit_number, floor, area_sqft, flat_type, owner_name, tenant_name FROM flats WHERE id = ? AND association_id = ?').get(
      auth.flatId,
      auth.associationId
    );
    const events = getLedgerEvents(db, auth.associationId, auth.flatId);
    const balancePaise = computeFlatBalancePaise(events, auth.flatId);
    const receipts = db
      .prepare('SELECT * FROM receipts WHERE association_id = ? AND flat_id = ? ORDER BY paid_date DESC, issued_at DESC')
      .all(auth.associationId, auth.flatId);
    res.json({ flat, balancePaise, events, receipts });
  });

  // Read any specific flat ledger — strictly forbidden for residents trying other flats!
  router.get('/ledger/flat/:flatId', (req, res) => {
    const auth = req.auth!;
    const targetFlatId = req.params.flatId;
    const isSelf = auth.flatId === targetFlatId;
    if (!isSelf && !hasPermission(auth.role, 'finance.all_dues_read')) {
      res.status(403).json({ error: 'Forbidden: you can only view your own flat ledger.' });
      return;
    }
    const flat = db.prepare('SELECT id, unit_number, floor, area_sqft, flat_type, owner_name, tenant_name FROM flats WHERE id = ? AND association_id = ?').get(
      targetFlatId,
      auth.associationId
    );
    if (!flat) {
      res.status(404).json({ error: 'Flat not found' });
      return;
    }
    const events = getLedgerEvents(db, auth.associationId, targetFlatId);
    const balancePaise = computeFlatBalancePaise(events, targetFlatId);
    const receipts = db
      .prepare('SELECT * FROM receipts WHERE association_id = ? AND flat_id = ? ORDER BY paid_date DESC')
      .all(auth.associationId, targetFlatId);
    res.json({ flat, balancePaise, events, receipts });
  });

  // Flat-wise dues list (STRICTLY Treasurer, President, Secretary, Auditor, Admin)
  router.get('/ledger/flats-dues', requirePerm('finance.all_dues_read'), (req, res) => {
    const assocId = req.auth!.associationId;
    const flats = db
      .prepare('SELECT id, unit_number, block_id, floor, area_sqft, flat_type, owner_name, tenant_name, owner_phone, tenant_phone, consent_show_phone FROM flats WHERE association_id = ? AND active = 1 ORDER BY unit_number ASC')
      .all(assocId) as Array<Record<string, unknown>>;
    const events = getLedgerEvents(db, assocId);

    const rows = flats.map((f) => {
      const fid = String(f.id);
      const balancePaise = computeFlatBalancePaise(events, fid);
      const flatCharges = events.filter((e) => e.flatId === fid && e.entryType === 'charge');
      const unpaidPeriods = flatCharges.length;
      return {
        id: fid,
        unitNumber: f.unit_number,
        flatType: f.flat_type,
        areaSqft: f.area_sqft,
        residentName: f.tenant_name || f.owner_name,
        ownerName: f.owner_name,
        balancePaise,
        hasPhone: Boolean(f.tenant_phone || f.owner_phone),
        chargeCount: unpaidPeriods,
      };
    });
    res.json({ flats: rows });
  });

  // All ledger events (restricted)
  router.get('/ledger/events', requirePerm('finance.all_dues_read'), (req, res) => {
    const limit = Math.min(500, Math.max(10, Number(req.query.limit) || 120));
    const events = getLedgerEvents(db, req.auth!.associationId);
    res.json({ total: events.length, events: events.slice(-limit).reverse() });
  });

  // Verify ledger hash chain & double-entry trial balance
  router.get('/ledger/verify', requirePerm('audit.read'), (req, res) => {
    const assocId = req.auth!.associationId;
    const chain = verifyLedgerHashChain(db, assocId);
    const events = getLedgerEvents(db, assocId);
    const tb = computeTrialBalance(events);
    res.json({
      hashChain: chain,
      trialBalance: {
        isBalanced: tb.isBalanced,
        totalDebitPaise: tb.totalDebitPaise,
        totalCreditPaise: tb.totalCreditPaise,
      },
    });
  });

  // Reverse a ledger entry (append-only!)
  router.post('/ledger/events/:id/reverse', requirePerm('ledger.reverse'), (req, res) => {
    const reason = String(req.body?.reason || '').trim();
    if (!reason) {
      res.status(400).json({ error: 'A reason is mandatory for creating a reversing entry.' });
      return;
    }
    try {
      const eventId = String(req.params.id);
      const rev = reverseLedgerEvent(db, req.auth!.associationId, eventId, req.auth!.userId, reason);
      db.prepare('UPDATE receipts SET reversed_by_event_id = ? WHERE ledger_event_id = ? AND association_id = ?').run(
        rev.id,
        eventId,
        req.auth!.associationId
      );
      appendAuditLog(db, {
        associationId: req.auth!.associationId,
        action: 'ledger.reversed',
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        entityType: 'ledger_event',
        entityId: eventId,
        summary: `Reversed ledger entry ${eventId}: ${reason}`,
        meta: { reversalEventId: rev.id, amountPaise: rev.amountPaise },
      });
      res.status(201).json({ reversal: rev });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Dues structures
  router.get('/dues-structures', requirePerm('finance.summary_read'), (req, res) => {
    const rows = db
      .prepare('SELECT * FROM dues_structures WHERE association_id = ? ORDER BY effective_from DESC, name ASC')
      .all(req.auth!.associationId);
    res.json({ structures: rows });
  });

  router.post('/dues-structures', requirePerm('dues.structure_manage'), (req, res) => {
    const b = req.body || {};
    const id = generateId('ds');
    const ratePaise = b.ratePaise !== undefined ? Number(b.ratePaise) : parseRupeesToPaise(b.rateInr || 0);
    const areaRatePaise = b.areaRatePaise !== undefined ? Number(b.areaRatePaise) : parseRupeesToPaise(b.areaRateInr || 0);
    db.prepare(
      `INSERT INTO dues_structures (id, association_id, name, name_ta, charge_type, calc_mode, rate_paise, area_rate_paise, fund, effective_from, effective_to, resolution_id, bylaw_note, active, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      id, req.auth!.associationId, String(b.name || 'Maintenance Charge'), b.nameTa || null,
      String(b.chargeType || 'maintenance'), String(b.calcMode || 'flat'),
      ratePaise, areaRatePaise, String(b.fund || 'general'),
      String(b.effectiveFrom || new Date().toISOString().slice(0, 10)),
      b.effectiveTo || null, b.resolutionId || null,
      String(b.bylawNote || 'Starter template — check your bylaws and state law.'),
      req.auth!.userId, new Date().toISOString()
    );
    appendAuditLog(db, {
      associationId: req.auth!.associationId, action: 'dues_structure.created',
      actorId: req.auth!.userId, actorRole: req.auth!.role, entityType: 'dues_structure', entityId: id,
      summary: `Created dues structure: ${b.name}`,
    });
    res.status(201).json({ id });
  });

  // Generate monthly bills for all active flats
  router.post('/dues/generate', requirePerm('dues.bill_generate'), (req, res) => {
    const period = String(req.body?.period || '').trim();
    if (!/^\d{4}-\d{2}$/.test(period)) {
      res.status(400).json({ error: 'Period must be YYYY-MM (e.g. 2027-01).' });
      return;
    }
    const assocId = req.auth!.associationId;
    const periodDate = `${period}-01`;

    // Idempotency guard: avoid double billing same period + charge
    const existing = db
      .prepare(`SELECT COUNT(*) as c FROM ledger_events WHERE association_id = ? AND entry_type = 'charge' AND period = ?`)
      .get(assocId, period) as { c: number };
    if (existing.c > 0 && !req.body?.force) {
      res.status(409).json({ error: `Bills already exist for ${period} (${existing.c} entries).` });
      return;
    }

    const structures = db
      .prepare(
        `SELECT * FROM dues_structures
         WHERE association_id = ? AND active = 1
           AND effective_from <= ?
           AND (effective_to IS NULL OR effective_to >= ?)`
      )
      .all(assocId, periodDate, periodDate) as Array<Record<string, unknown>>;
    const flats = db
      .prepare('SELECT id, unit_number, area_sqft FROM flats WHERE association_id = ? AND active = 1')
      .all(assocId) as Array<{ id: string; unit_number: string; area_sqft: number }>;

    let generated = 0;
    for (const f of flats) {
      for (const st of structures) {
        if (st.charge_type === 'parking' || st.charge_type === 'transfer') continue;
        let amt = Number(st.rate_paise);
        if (st.calc_mode === 'area') amt = Number(st.area_rate_paise) * f.area_sqft;
        if (st.calc_mode === 'mixed') amt = Number(st.rate_paise) + Number(st.area_rate_paise) * f.area_sqft;
        if (amt <= 0) continue;
        const creditAcc = st.fund === 'sinking' ? '4060' : st.fund === 'corpus' ? '4070' : '4010';
        appendLedgerEvent(db, {
          associationId: assocId, entryType: 'charge', debitAccount: '1100', creditAccount: creditAcc,
          amountPaise: amt, fund: (st.fund as 'general' | 'sinking' | 'corpus') || 'general',
          flatId: f.id, period, occurredAt: periodDate, recordedBy: req.auth!.userId,
          resolutionId: st.resolution_id ? String(st.resolution_id) : null,
          description: `${st.name} ${period} — Flat ${f.unit_number}`,
        });
        generated++;
      }
    }
    appendAuditLog(db, {
      associationId: assocId, action: 'dues.generated', actorId: req.auth!.userId, actorRole: req.auth!.role,
      summary: `Generated ${generated} due entries for ${period} across ${flats.length} flats.`,
    });
    res.status(201).json({ period, flats: flats.length, entriesCreated: generated });
  });

  // Waiver / Write-off request (requires committee approval!)
  router.post('/dues/waive', requirePerm('receipts.record'), (req, res) => {
    const { flatId, amountInr, reason } = req.body || {};
    if (!flatId || !reason || String(reason).trim().length < 5) {
      res.status(400).json({ error: 'flatId and a clear reason are required.' });
      return;
    }
    const amountPaise = parseRupeesToPaise(amountInr);
    const id = generateId('apr');
    db.prepare(
      `INSERT INTO approval_requests (id, association_id, kind, target_id, title, amount_paise, payload_json, required_approvals, requested_by, status, created_at)
       VALUES (?, ?, 'writeoff', ?, ?, ?, ?, 2, ?, 'pending', ?)`
    ).run(
      id, req.auth!.associationId, flatId,
      `Waiver/Write-off ${formatINR(amountPaise)} — ${reason}`,
      amountPaise, JSON.stringify({ flatId, amountPaise, reason }),
      req.auth!.userId, new Date().toISOString()
    );
    appendAuditLog(db, {
      associationId: req.auth!.associationId, action: 'writeoff.requested',
      actorId: req.auth!.userId, actorRole: req.auth!.role, entityType: 'approval_request', entityId: id,
      summary: `Requested waiver ${formatINR(amountPaise)} for flat ${flatId}`,
    });
    res.status(201).json({ approvalRequestId: id, status: 'pending_approval' });
  });

  // Receipts
  router.get('/receipts', (req, res) => {
    const auth = req.auth!;
    if (hasPermission(auth.role, 'finance.all_dues_read')) {
      const rows = db
        .prepare(
          `SELECT r.*, f.unit_number, f.owner_name, f.tenant_name
           FROM receipts r JOIN flats f ON f.id = r.flat_id
           WHERE r.association_id = ? ORDER BY r.paid_date DESC, r.issued_at DESC LIMIT 200`
        )
        .all(auth.associationId);
      res.json({ receipts: rows });
      return;
    }
    if (!auth.flatId) {
      res.json({ receipts: [] });
      return;
    }
    const rows = db
      .prepare(
        `SELECT r.*, f.unit_number, f.owner_name, f.tenant_name
         FROM receipts r JOIN flats f ON f.id = r.flat_id
         WHERE r.association_id = ? AND r.flat_id = ? ORDER BY r.paid_date DESC`
      )
      .all(auth.associationId, auth.flatId);
    res.json({ receipts: rows });
  });

  router.post('/receipts', requirePerm('receipts.record'), (req, res) => {
    const b = req.body || {};
    const assocId = req.auth!.associationId;
    const flat = db.prepare('SELECT id, unit_number, owner_name, tenant_name FROM flats WHERE id = ? AND association_id = ?').get(
      String(b.flatId || ''), assocId
    ) as { id: string; unit_number: string; owner_name: string; tenant_name: string | null } | undefined;
    if (!flat) {
      res.status(404).json({ error: 'Flat not found.' });
      return;
    }
    let amountPaise: number;
    try {
      amountPaise = b.amountPaise !== undefined ? Number(b.amountPaise) : parseRupeesToPaise(b.amountInr);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }
    const mode = String(b.mode || 'upi').toLowerCase();
    const paidDate = String(b.paidDate || new Date().toISOString().slice(0, 10));
    const receiptNo = nextReceiptNumber(db, assocId);
    const debitAcc = mode === 'cash' ? '1010' : mode === 'cheque' ? '1110' : '1020';

    try {
      const ev = appendLedgerEvent(db, {
        associationId: assocId, entryType: 'payment', debitAccount: debitAcc, creditAccount: '1100',
        amountPaise, fund: 'general', flatId: flat.id, period: paidDate.slice(0, 7), occurredAt: paidDate,
        recordedBy: req.auth!.userId, referenceType: 'receipt',
        description: `Receipt ${receiptNo} (${mode.toUpperCase()}) — Flat ${flat.unit_number}`,
      });
      const id = generateId('rcp');
      db.prepare(
        `INSERT INTO receipts (id, association_id, receipt_no, flat_id, ledger_event_id, amount_paise, paid_date, mode, reference, bank_name, cheque_status, notes, issued_by, issued_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id, assocId, receiptNo, flat.id, ev.id, amountPaise, paidDate, mode,
        b.reference || null, b.bankName || null, mode === 'cheque' ? 'received' : null,
        b.notes || null, req.auth!.name, new Date().toISOString()
      );
      appendAuditLog(db, {
        associationId: assocId, action: 'receipt.recorded', actorId: req.auth!.userId, actorRole: req.auth!.role,
        entityType: 'receipt', entityId: id,
        summary: `Recorded receipt ${receiptNo} for ${flat.unit_number} (${formatINR(amountPaise)}, ${mode})`,
      });
      res.status(201).json({ id, receiptNo, ledgerEventId: ev.id, amountPaise });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Update cheque clearing status (creates clearing/bounce ledger event!)
  router.put('/receipts/:id/cheque', requirePerm('receipts.record'), (req, res) => {
    const status = String(req.body?.status || '').toLowerCase();
    if (!['received', 'deposited', 'cleared', 'bounced'].includes(status)) {
      res.status(400).json({ error: 'Invalid cheque status.' });
      return;
    }
    const rcp = db.prepare('SELECT * FROM receipts WHERE id = ? AND association_id = ?').get(
      String(req.params.id), req.auth!.associationId
    ) as Record<string, unknown> | undefined;
    if (!rcp) {
      res.status(404).json({ error: 'Receipt not found.' });
      return;
    }
    db.prepare('UPDATE receipts SET cheque_status = ? WHERE id = ?').run(status, String(rcp.id));
    if (status === 'cleared' && rcp.cheque_status !== 'cleared') {
      appendLedgerEvent(db, {
        associationId: req.auth!.associationId, entryType: 'adjustment', debitAccount: '1020', creditAccount: '1110',
        amountPaise: Number(rcp.amount_paise), flatId: String(rcp.flat_id),
        occurredAt: new Date().toISOString().slice(0, 10), recordedBy: req.auth!.userId,
        referenceType: 'receipt', referenceId: String(rcp.id),
        description: `Cheque cleared for Receipt ${rcp.receipt_no}`,
      });
    } else if (status === 'bounced' && !rcp.reversed_by_event_id) {
      const rev = reverseLedgerEvent(db, req.auth!.associationId, String(rcp.ledger_event_id), req.auth!.userId, 'Cheque bounced');
      db.prepare('UPDATE receipts SET reversed_by_event_id = ? WHERE id = ?').run(rev.id, String(rcp.id));
    }
    res.json({ ok: true, status });
  });

  // Receipt PDF download (binary %PDF)
  router.get('/receipts/:id/pdf', async (req, res) => {
    const auth = req.auth!;
    const rcp = db
      .prepare(
        `SELECT r.*, f.unit_number, f.owner_name, f.tenant_name, a.name as assoc_name, a.name_ta as assoc_name_ta, a.address, a.registration_no
         FROM receipts r
         JOIN flats f ON f.id = r.flat_id
         JOIN associations a ON a.id = r.association_id
         WHERE r.id = ? AND r.association_id = ?`
      )
      .get(req.params.id, auth.associationId) as Record<string, unknown> | undefined;
    if (!rcp) {
      res.status(404).json({ error: 'Receipt not found' });
      return;
    }
    if (auth.flatId !== String(rcp.flat_id) && !hasPermission(auth.role, 'finance.all_dues_read')) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const buf = await generateReceiptPdfBuffer({
      associationName: String(rcp.assoc_name),
      associationNameTa: rcp.assoc_name_ta ? String(rcp.assoc_name_ta) : undefined,
      address: rcp.address ? String(rcp.address) : undefined,
      registrationNo: rcp.registration_no ? String(rcp.registration_no) : undefined,
      receiptNo: String(rcp.receipt_no),
      flatNumber: String(rcp.unit_number),
      residentName: String(rcp.tenant_name || rcp.owner_name),
      amountPaise: Number(rcp.amount_paise),
      paidDate: String(rcp.paid_date),
      mode: String(rcp.mode),
      reference: rcp.reference ? String(rcp.reference) : undefined,
      notes: rcp.notes ? String(rcp.notes) : undefined,
      issuedBy: String(rcp.issued_by),
      issuedAt: String(rcp.issued_at),
      reversed: Boolean(rcp.reversed_by_event_id),
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="receipt-${rcp.receipt_no}.pdf"`);
    res.send(buf);
  });

  // Print-ready bilingual HTML receipt (perfect Tamil Unicode shaping via Noto Sans Tamil)
  router.get('/receipts/:id/print', (req, res) => {
    const auth = req.auth!;
    const rcp = db
      .prepare(
        `SELECT r.*, f.unit_number, f.owner_name, f.tenant_name, a.name as assoc_name, a.name_ta as assoc_name_ta, a.address, a.registration_no
         FROM receipts r
         JOIN flats f ON f.id = r.flat_id
         JOIN associations a ON a.id = r.association_id
         WHERE r.id = ? AND r.association_id = ?`
      )
      .get(req.params.id, auth.associationId) as Record<string, unknown> | undefined;
    if (!rcp) {
      res.status(404).send('Receipt not found');
      return;
    }
    if (auth.flatId !== String(rcp.flat_id) && !hasPermission(auth.role, 'finance.all_dues_read')) {
      res.status(403).send('Forbidden');
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(
      renderPrintableReceiptHtml({
        associationName: String(rcp.assoc_name),
        associationNameTa: rcp.assoc_name_ta ? String(rcp.assoc_name_ta) : undefined,
        address: rcp.address ? String(rcp.address) : undefined,
        registrationNo: rcp.registration_no ? String(rcp.registration_no) : undefined,
        receiptNo: String(rcp.receipt_no),
        flatNumber: String(rcp.unit_number),
        residentName: String(rcp.tenant_name || rcp.owner_name),
        amountPaise: Number(rcp.amount_paise),
        paidDate: String(rcp.paid_date),
        mode: String(rcp.mode),
        reference: rcp.reference ? String(rcp.reference) : undefined,
        notes: rcp.notes ? String(rcp.notes) : undefined,
        issuedBy: String(rcp.issued_by),
        issuedAt: String(rcp.issued_at),
        reversed: Boolean(rcp.reversed_by_event_id),
      })
    );
  });

  // Receipt WhatsApp share URL
  router.get('/receipts/:id/share', (req, res) => {
    const auth = req.auth!;
    const lang = req.query.lang === 'ta' ? 'ta' : 'en';
    const rcp = db
      .prepare(
        `SELECT r.*, f.unit_number, f.owner_phone, f.tenant_phone, a.name as assoc_name
         FROM receipts r JOIN flats f ON f.id = r.flat_id JOIN associations a ON a.id = r.association_id
         WHERE r.id = ? AND r.association_id = ?`
      )
      .get(req.params.id, auth.associationId) as Record<string, unknown> | undefined;
    if (!rcp) {
      res.status(404).json({ error: 'Receipt not found' });
      return;
    }
    if (auth.flatId !== String(rcp.flat_id) && !hasPermission(auth.role, 'finance.all_dues_read')) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const text = buildReceiptShareText({
      lang,
      associationName: String(rcp.assoc_name),
      receiptNo: String(rcp.receipt_no),
      flatNumber: String(rcp.unit_number),
      amountFormatted: formatINR(Number(rcp.amount_paise)),
      paidDate: String(rcp.paid_date),
      mode: String(rcp.mode).toUpperCase(),
      reference: rcp.reference ? String(rcp.reference) : undefined,
    });
    const phone = hasPermission(auth.role, 'residents.contact_private')
      ? String(rcp.tenant_phone || rcp.owner_phone || '')
      : '';
    res.json({ text, whatsappUrl: formatWhatsAppUrl(phone, text) });
  });

  // Local UPI QR Code (display only — app handles NO payments!)
  router.get('/upi/qr', async (req, res) => {
    const assoc = db.prepare('SELECT name, upi_id, bank_name, bank_account_holder, bank_account_number_masked, bank_ifsc FROM associations WHERE id = ?').get(
      req.auth!.associationId
    ) as Record<string, unknown> | undefined;
    if (!assoc || !assoc.upi_id) {
      res.status(404).json({ error: 'UPI ID not configured' });
      return;
    }
    const amountPaise = req.query.amountPaise ? Number(req.query.amountPaise) : undefined;
    const note = req.query.note ? String(req.query.note) : 'Maintenance dues';
    const uri = buildUpiUri({
      upiId: String(assoc.upi_id),
      payeeName: String(assoc.bank_account_holder || assoc.name),
      amountPaise,
      note,
    });
    const qrDataUrl = await QRCode.toDataURL(uri, { width: 240, margin: 2, color: { dark: '#134e4a', light: '#ffffff' } });
    res.json({
      uri,
      qrDataUrl,
      upiId: assoc.upi_id,
      bankName: assoc.bank_name,
      accountHolder: assoc.bank_account_holder,
      accountMasked: assoc.bank_account_number_masked,
      ifsc: assoc.bank_ifsc,
      disclaimer: 'Display only. Pay directly via your UPI app and share reference with treasurer.',
    });
  });

  // Expenses & Approval Workflow (Segregation of duties!)
  router.get('/expenses', requirePerm('finance.summary_read'), (req, res) => {
    const rows = db
      .prepare(
        `SELECT e.*, v.name as vendor_name, u.name as recorded_by_name
         FROM expenses e
         LEFT JOIN vendors v ON v.id = e.vendor_id
         LEFT JOIN users u ON u.id = e.recorded_by
         WHERE e.association_id = ?
         ORDER BY e.expense_date DESC, e.created_at DESC LIMIT 200`
      )
      .all(req.auth!.associationId);
    res.json({ expenses: rows });
  });

  router.post('/expenses', requirePerm('expenses.record'), (req, res) => {
    const b = req.body || {};
    const assocId = req.auth!.associationId;
    const assoc = db.prepare('SELECT expense_approval_threshold_paise, required_approvals_above_threshold FROM associations WHERE id = ?').get(assocId) as {
      expense_approval_threshold_paise: number;
      required_approvals_above_threshold: number;
    };
    const amountPaise = b.amountPaise !== undefined ? Number(b.amountPaise) : parseRupeesToPaise(b.amountInr);
    const category = String(b.category || 'miscellaneous');
    const expDate = String(b.expenseDate || new Date().toISOString().slice(0, 10));
    const needsApproval = amountPaise > assoc.expense_approval_threshold_paise;
    const expId = generateId('exp');

    if (needsApproval) {
      const aprId = generateId('apr');
      db.prepare(
        `INSERT INTO expenses (id, association_id, category, vendor_id, budget_line, amount_paise, expense_date, paid_mode, reference, bill_file_id, description, description_ta, status, recorded_by, approval_request_id, resolution_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?, ?, ?, ?)`
      ).run(
        expId, assocId, category, b.vendorId || null, category, amountPaise, expDate,
        b.paidMode || 'neft', b.reference || null, b.billFileId || null,
        String(b.description || ''), b.descriptionTa || null, req.auth!.userId,
        aprId, b.resolutionId || null, new Date().toISOString()
      );
      db.prepare(
        `INSERT INTO approval_requests (id, association_id, kind, target_id, title, amount_paise, payload_json, required_approvals, requested_by, status, created_at)
         VALUES (?, ?, 'expense', ?, ?, ?, ?, ?, ?, 'pending', ?)`
      ).run(
        aprId, assocId, expId, `Expense: ${b.description} (${formatINR(amountPaise)})`,
        amountPaise, JSON.stringify({ expenseId: expId }),
        assoc.required_approvals_above_threshold, req.auth!.userId, new Date().toISOString()
      );
      appendAuditLog(db, {
        associationId: assocId, action: 'expense.pending_approval', actorId: req.auth!.userId, actorRole: req.auth!.role,
        entityType: 'expense', entityId: expId,
        summary: `Expense ${formatINR(amountPaise)} queued for ${assoc.required_approvals_above_threshold} approvals (threshold exceeded).`,
      });
      res.status(201).json({ id: expId, status: 'pending_approval', approvalRequestId: aprId });
      return;
    }

    const acc = EXPENSE_CATEGORY_TO_ACCOUNT[category] || '5190';
    const creditAcc = b.paidMode === 'cash' ? '1010' : '1020';
    const ev = appendLedgerEvent(db, {
      associationId: assocId, entryType: 'expense', debitAccount: acc, creditAccount: creditAcc,
      amountPaise, fund: 'general', period: expDate.slice(0, 7), occurredAt: expDate,
      recordedBy: req.auth!.userId, referenceType: 'expense', referenceId: expId,
      resolutionId: b.resolutionId || null, description: String(b.description || category),
    });
    db.prepare(
      `INSERT INTO expenses (id, association_id, category, vendor_id, budget_line, amount_paise, expense_date, paid_mode, reference, bill_file_id, description, description_ta, status, recorded_by, ledger_event_id, resolution_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?)`
    ).run(
      expId, assocId, category, b.vendorId || null, category, amountPaise, expDate,
      b.paidMode || 'neft', b.reference || null, b.billFileId || null,
      String(b.description || ''), b.descriptionTa || null, req.auth!.userId, ev.id,
      b.resolutionId || null, new Date().toISOString()
    );
    appendAuditLog(db, {
      associationId: assocId, action: 'expense.recorded', actorId: req.auth!.userId, actorRole: req.auth!.role,
      entityType: 'expense', entityId: expId, summary: `Recorded expense ${formatINR(amountPaise)}: ${b.description}`,
    });
    res.status(201).json({ id: expId, status: 'approved', ledgerEventId: ev.id });
  });

  // Approvals & segregation of duties enforcement
  router.get('/approvals', requirePerm('finance.summary_read'), (req, res) => {
    const reqs = db
      .prepare(
        `SELECT ar.*, u.name as requested_by_name
         FROM approval_requests ar LEFT JOIN users u ON u.id = ar.requested_by
         WHERE ar.association_id = ? ORDER BY ar.created_at DESC LIMIT 50`
      )
      .all(req.auth!.associationId) as Array<Record<string, unknown>>;
    const withVotes = reqs.map((r) => ({
      ...r,
      votes: db.prepare('SELECT av.*, u.name as actor_name FROM approval_votes av LEFT JOIN users u ON u.id = av.actor_id WHERE av.request_id = ?').all(String(r.id)),
    }));
    res.json({ approvals: withVotes });
  });

  router.post('/approvals/:id/vote', (req, res) => {
    const auth = req.auth!;
    const ar = db.prepare('SELECT * FROM approval_requests WHERE id = ? AND association_id = ?').get(
      req.params.id, auth.associationId
    ) as Record<string, unknown> | undefined;
    if (!ar) {
      res.status(404).json({ error: 'Approval request not found' });
      return;
    }
    const permNeeded = ar.kind === 'writeoff' ? 'writeoff.approve' : 'expenses.approve';
    if (!hasPermission(auth.role, permNeeded)) {
      res.status(403).json({ error: `Forbidden: requires ${permNeeded}` });
      return;
    }
    // CRITICAL Segregation of Duties rule: requester cannot approve their own payment/expense!
    if (String(ar.requested_by) === auth.userId) {
      res.status(403).json({ error: 'Segregation of duties: you cannot approve your own request.' });
      return;
    }
    if (ar.status !== 'pending') {
      res.status(409).json({ error: `Request is already ${ar.status}` });
      return;
    }
    const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
    db.prepare(
      `INSERT INTO approval_votes (id, request_id, actor_id, actor_role, decision, note, decided_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(generateId('av'), String(ar.id), auth.userId, auth.role, decision, req.body?.note || null, new Date().toISOString());

    const votes = db.prepare('SELECT decision FROM approval_votes WHERE request_id = ?').all(String(ar.id)) as Array<{ decision: string }>;
    const approveCount = votes.filter((v) => v.decision === 'approve').length;
    const rejectCount = votes.filter((v) => v.decision === 'reject').length;

    let finalStatus = 'pending';
    if (rejectCount > 0) {
      finalStatus = 'rejected';
      db.prepare(`UPDATE approval_requests SET status = 'rejected', resolved_at = ? WHERE id = ?`).run(new Date().toISOString(), String(ar.id));
      if (ar.kind === 'expense' && ar.target_id) {
        db.prepare(`UPDATE expenses SET status = 'rejected' WHERE id = ?`).run(String(ar.target_id));
      }
    } else if (approveCount >= Number(ar.required_approvals)) {
      finalStatus = 'approved';
      db.prepare(`UPDATE approval_requests SET status = 'approved', resolved_at = ? WHERE id = ?`).run(new Date().toISOString(), String(ar.id));
      if (ar.kind === 'expense' && ar.target_id) {
        const exp = db.prepare('SELECT * FROM expenses WHERE id = ?').get(String(ar.target_id)) as Record<string, unknown> | undefined;
        if (exp) {
          const ev = appendLedgerEvent(db, {
            associationId: auth.associationId, entryType: 'expense',
            debitAccount: EXPENSE_CATEGORY_TO_ACCOUNT[String(exp.category)] || '5190',
            creditAccount: exp.paid_mode === 'cash' ? '1010' : '1020',
            amountPaise: Number(exp.amount_paise), fund: 'general',
            period: String(exp.expense_date).slice(0, 7), occurredAt: String(exp.expense_date),
            recordedBy: String(exp.recorded_by), approvedBy: auth.userId,
            referenceType: 'expense', referenceId: String(exp.id), description: String(exp.description),
          });
          db.prepare(`UPDATE expenses SET status = 'approved', ledger_event_id = ? WHERE id = ?`).run(ev.id, String(exp.id));
        }
      } else if (ar.kind === 'writeoff') {
        const payload = JSON.parse(String(ar.payload_json)) as { flatId: string; amountPaise: number; reason: string };
        appendLedgerEvent(db, {
          associationId: auth.associationId, entryType: 'write_off', debitAccount: '5120', creditAccount: '1100',
          amountPaise: payload.amountPaise, fund: 'general', flatId: payload.flatId,
          occurredAt: new Date().toISOString().slice(0, 10), recordedBy: String(ar.requested_by),
          approvedBy: auth.userId, description: `Approved waiver/write-off: ${payload.reason}`, reason: payload.reason,
        });
      }
    }

    appendAuditLog(db, {
      associationId: auth.associationId, action: `approval.${decision}`, actorId: auth.userId, actorRole: auth.role,
      entityType: 'approval_request', entityId: String(ar.id),
      summary: `${auth.name} voted ${decision} on ${ar.title} (status: ${finalStatus})`,
    });
    res.json({ status: finalStatus, approveCount, required: ar.required_approvals });
  });

  // Vendors (private ratings & notes stripped for residents!)
  router.get('/vendors', requirePerm('finance.summary_read'), (req, res) => {
    const canSeePrivate = hasPermission(req.auth!.role, 'contracts.manage');
    const rows = db.prepare('SELECT * FROM vendors WHERE association_id = ? AND active = 1 ORDER BY name ASC').all(
      req.auth!.associationId
    ) as Array<Record<string, unknown>>;
    const sanitized = rows.map((v) =>
      canSeePrivate
        ? v
        : { id: v.id, name: v.name, category: v.category }
    );
    res.json({ vendors: sanitized });
  });

  router.post('/vendors', requirePerm('contracts.manage'), (req, res) => {
    const b = req.body || {};
    const id = generateId('vnd');
    db.prepare(
      `INSERT INTO vendors (id, association_id, name, category, contact_name, phone, email, tax_note, private_notes, private_rating, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      id, req.auth!.associationId, String(b.name), String(b.category || 'miscellaneous'),
      b.contactName || null, b.phone || null, b.email || null, b.taxNote || null,
      b.privateNotes || null, b.privateRating ? Number(b.privateRating) : null, new Date().toISOString()
    );
    res.status(201).json({ id });
  });

  // Budget vs Actual
  router.get('/budget', requirePerm('finance.summary_read'), (req, res) => {
    const assocId = req.auth!.associationId;
    const fy = String(req.query.fy || '2026-27');
    const budgets = db.prepare('SELECT * FROM budgets WHERE association_id = ? AND fy = ?').all(assocId, fy) as Array<{
      category: string;
      annual_budget_paise: number;
    }>;
    const events = getLedgerEvents(db, assocId);
    const summary = computeSummaryFinances(events);
    const lines = budgets.map((b) => {
      const accCode = EXPENSE_CATEGORY_TO_ACCOUNT[b.category] || '5190';
      const actualPaise = summary.expensesByAccount[accCode] || 0;
      return {
        category: b.category,
        budgetPaise: b.annual_budget_paise,
        actualPaise,
        remainingPaise: b.annual_budget_paise - actualPaise,
        utilizationPct: b.annual_budget_paise > 0 ? Math.round((actualPaise / b.annual_budget_paise) * 100) : 0,
      };
    });
    res.json({ fy, lines });
  });

  // Bank statement import (CSV / text PDF parsed locally — requires Treasurer confirm!)
  router.get('/bank/statements', requirePerm('bank.import'), (req, res) => {
    const statements = db.prepare('SELECT * FROM bank_statements WHERE association_id = ? ORDER BY imported_at DESC').all(req.auth!.associationId);
    const transactions = db
      .prepare(
        `SELECT bt.*, f.unit_number as suggested_unit, cf.unit_number as confirmed_unit
         FROM bank_transactions bt
         LEFT JOIN flats f ON f.id = bt.suggested_flat_id
         LEFT JOIN flats cf ON cf.id = bt.confirmed_flat_id
         WHERE bt.association_id = ? ORDER BY bt.tx_date DESC LIMIT 300`
      )
      .all(req.auth!.associationId);
    res.json({ statements, transactions });
  });

  router.post('/bank/import', requirePerm('bank.import'), (req, res) => {
    const { fileName, content, contentBase64, mimeType } = req.body || {};
    const assocId = req.auth!.associationId;
    let parsed = [];
    if (mimeType === 'application/pdf' && contentBase64) {
      const buf = Buffer.from(String(contentBase64), 'base64');
      const text = extractTextFromPdfBuffer(buf);
      parsed = parseBankPdfText(text);
    } else {
      parsed = parseBankCsv(String(content || ''));
    }

    const flats = db.prepare('SELECT id, unit_number, owner_name, tenant_name FROM flats WHERE association_id = ? AND active = 1').all(assocId) as Array<{
      id: string;
      unit_number: string;
      owner_name: string;
      tenant_name: string | null;
    }>;
    const events = getLedgerEvents(db, assocId);
    const candidates = flats.map((f) => ({
      id: f.id,
      unitNumber: f.unit_number,
      residentName: f.tenant_name || f.owner_name,
      balancePaise: Math.max(0, computeFlatBalancePaise(events, f.id)),
    }));

    const stmtId = generateId('stmt');
    db.prepare(
      `INSERT INTO bank_statements (id, association_id, file_name, imported_by, imported_at, tx_count)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(stmtId, assocId, String(fileName || 'statement.csv').slice(0, 120), req.auth!.userId, new Date().toISOString(), parsed.length);

    let suggestedCount = 0;
    for (const row of parsed) {
      const match =
        row.direction === 'credit'
          ? suggestFlatMatchForCredit({ amountPaise: row.amountPaise, description: row.description, reference: row.reference }, candidates)
          : { flatId: null, score: 0, reasons: [] };
      if (match.flatId) suggestedCount++;
      db.prepare(
        `INSERT INTO bank_transactions (id, statement_id, association_id, tx_date, description, reference, amount_paise, direction, status, suggested_flat_id, match_score, match_reasons)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        generateId('btx'), stmtId, assocId, row.txDate, row.description, row.reference,
        row.amountPaise, row.direction, row.direction === 'credit' ? (match.flatId ? 'unmatched' : 'suspense') : 'ignored',
        match.flatId, match.score, match.reasons.join('; ')
      );
    }

    appendAuditLog(db, {
      associationId: assocId, action: 'bank.imported', actorId: req.auth!.userId, actorRole: req.auth!.role,
      entityType: 'bank_statement', entityId: stmtId,
      summary: `Imported bank statement (${parsed.length} rows, ${suggestedCount} suggested matches).`,
    });
    res.status(201).json({ statementId: stmtId, txCount: parsed.length, suggestedMatches: suggestedCount });
  });

  // Treasurer confirms a single bank credit match -> creates immutable payment + receipt!
  router.post('/bank/transactions/:id/confirm', requirePerm('bank.import'), (req, res) => {
    const assocId = req.auth!.associationId;
    const tx = db.prepare('SELECT * FROM bank_transactions WHERE id = ? AND association_id = ?').get(String(req.params.id), assocId) as Record<string, unknown> | undefined;
    if (!tx) {
      res.status(404).json({ error: 'Bank transaction not found' });
      return;
    }
    if (tx.status === 'matched') {
      res.status(409).json({ error: 'Transaction already confirmed.' });
      return;
    }
    const flatId = String(req.body?.flatId || tx.suggested_flat_id || '');
    const flat = db.prepare('SELECT id, unit_number FROM flats WHERE id = ? AND association_id = ?').get(flatId, assocId) as { id: string; unit_number: string } | undefined;
    if (!flat) {
      res.status(400).json({ error: 'Select a valid flat before confirming.' });
      return;
    }

    const receiptNo = nextReceiptNumber(db, assocId);
    const ev = appendLedgerEvent(db, {
      associationId: assocId, entryType: 'payment', debitAccount: '1020', creditAccount: '1100',
      amountPaise: Number(tx.amount_paise), fund: 'general', flatId: flat.id,
      period: String(tx.tx_date).slice(0, 7), occurredAt: String(tx.tx_date),
      recordedBy: req.auth!.userId, referenceType: 'bank_tx', referenceId: String(tx.id),
      description: `Confirmed bank credit ${receiptNo} — Flat ${flat.unit_number}`,
    });
    const rcpId = generateId('rcp');
    db.prepare(
      `INSERT INTO receipts (id, association_id, receipt_no, flat_id, ledger_event_id, amount_paise, paid_date, mode, reference, notes, issued_by, issued_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'bank', ?, ?, ?, ?)`
    ).run(
      rcpId, assocId, receiptNo, flat.id, ev.id, Number(tx.amount_paise),
      String(tx.tx_date), String(tx.reference || tx.description || ''), 'Confirmed from bank statement import',
      req.auth!.name, new Date().toISOString()
    );
    db.prepare(
      `UPDATE bank_transactions SET status = 'matched', confirmed_flat_id = ?, receipt_id = ?, confirmed_by = ?, confirmed_at = ? WHERE id = ?`
    ).run(flat.id, rcpId, req.auth!.userId, new Date().toISOString(), String(tx.id));

    appendAuditLog(db, {
      associationId: assocId, action: 'bank.match_confirmed', actorId: req.auth!.userId, actorRole: req.auth!.role,
      entityType: 'bank_transaction', entityId: String(tx.id),
      summary: `Confirmed bank credit ${formatINR(Number(tx.amount_paise))} -> ${flat.unit_number} (${receiptNo})`,
    });
    res.json({ ok: true, receiptId: rcpId, receiptNo });
  });

  // Bank reconciliation summary
  router.get('/bank/reconciliation', requirePerm('reports.full_export'), (req, res) => {
    const assocId = req.auth!.associationId;
    const events = getLedgerEvents(db, assocId);
    const summary = computeSummaryFinances(events);
    const latestStmt = db.prepare('SELECT * FROM bank_statements WHERE association_id = ? ORDER BY imported_at DESC LIMIT 1').get(assocId) as Record<string, unknown> | undefined;
    const unmatchedCredits = db
      .prepare(`SELECT COALESCE(SUM(amount_paise), 0) as total, COUNT(*) as count FROM bank_transactions WHERE association_id = ? AND direction = 'credit' AND status IN ('unmatched', 'suspense')`)
      .get(assocId) as { total: number; count: number };
    const bookBankPaise = summary.operatingBankPaise;
    const statementBalancePaise = latestStmt?.closing_balance_paise ? Number(latestStmt.closing_balance_paise) : bookBankPaise + unmatchedCredits.total;
    res.json({
      bookBankPaise,
      statementBalancePaise,
      unmatchedCreditsPaise: unmatchedCredits.total,
      unmatchedCount: unmatchedCredits.count,
      differencePaise: statementBalancePaise - bookBankPaise,
    });
  });

  // Exports: CSV, Excel (.xlsx), Year-End PDF pack, Dues Ageing (committee only)
  router.get('/reports/ageing', requirePerm('finance.all_dues_read'), (req, res) => {
    const assocId = req.auth!.associationId;
    const flats = db.prepare('SELECT id, unit_number FROM flats WHERE association_id = ? AND active = 1').all(assocId) as Array<{ id: string; unit_number: string }>;
    const events = getLedgerEvents(db, assocId);
    const buckets = { current_0_30: 0, days_31_60: 0, days_61_90: 0, over_90: 0 };
    const byFlat = [];
    for (const f of flats) {
      const bal = computeFlatBalancePaise(events, f.id);
      if (bal <= 0) continue;
      if (bal <= 400000) buckets.current_0_30 += bal;
      else if (bal <= 800000) buckets.days_31_60 += bal;
      else if (bal <= 1200000) buckets.days_61_90 += bal;
      else buckets.over_90 += bal;
      byFlat.push({ unitNumber: f.unit_number, balancePaise: bal });
    }
    res.json({ buckets, pendingFlatCount: byFlat.length, note: 'Committee/auditor view only. Never publish defaulter lists.' });
  });

  router.get('/reports/ledger.csv', requirePerm('reports.full_export'), (req, res) => {
    const events = getLedgerEvents(db, req.auth!.associationId);
    const csv = buildCsvDocument(
      ['Seq', 'Date', 'Type', 'Debit', 'Credit', 'Amount (INR)', 'Fund', 'Period', 'Description', 'Reason', 'Recorded By', 'Hash'],
      events.map((e) => [
        e.seq, e.occurredAt, e.entryType, e.debitAccount, e.creditAccount,
        (e.amountPaise / 100).toFixed(2), e.fund, e.period || '', e.description, e.reason || '', e.recordedBy, e.hash.slice(0, 12),
      ])
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="kuzhu-kanakku-ledger.csv"');
    res.send(csv);
  });

  router.get('/reports/ledger.xlsx', requirePerm('reports.full_export'), async (req, res) => {
    const assocId = req.auth!.associationId;
    const events = getLedgerEvents(db, assocId);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Kuzhu Kanakku';
    const ws = wb.addWorksheet('Ledger');
    ws.addRow(['Seq', 'Date', 'Type', 'Debit', 'Credit', 'Amount (INR)', 'Fund', 'Period', 'Description', 'Reason', 'Hash']);
    for (const e of events) {
      ws.addRow([
        e.seq, e.occurredAt, e.entryType, e.debitAccount, e.creditAccount,
        e.amountPaise / 100, e.fund, e.period || '', e.description, e.reason || '', e.hash.slice(0, 16),
      ]);
    }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="kuzhu-kanakku-ledger.xlsx"');
    await wb.xlsx.write(res);
    res.end();
  });

  router.get('/reports/year-end/pdf', requirePerm('reports.full_export'), async (req, res) => {
    const assocId = req.auth!.associationId;
    const assoc = db.prepare('SELECT name FROM associations WHERE id = ?').get(assocId) as { name: string };
    const events = getLedgerEvents(db, assocId);
    const s = computeSummaryFinances(events);
    const tb = computeTrialBalance(events);
    const chain = verifyLedgerHashChain(db, assocId);
    const buf = await generateSummaryReportPdfBuffer({
      associationName: assoc.name,
      title: 'Year-End Auditor & AGM Summary Pack (FY 2026–27)',
      subtitle: `Generated ${new Date().toISOString().slice(0, 10)} | Hash Chain: ${chain.valid ? 'VERIFIED' : 'ALERT'} (${chain.count} events) | Trial Balance: ${tb.isBalanced ? 'BALANCED' : 'UNBALANCED'}`,
      rows: [
        { label: 'Operating Bank Balance', value: formatINR(s.operatingBankPaise) },
        { label: 'Cash in Hand', value: formatINR(s.cashInHandPaise) },
        { label: 'Sinking Fund Reserve', value: formatINR(s.sinkingFundPaise) },
        { label: 'Corpus Fund Reserve', value: formatINR(s.corpusFundPaise) },
        { label: 'Total Income (YTD)', value: formatINR(s.totalIncomePaise) },
        { label: 'Total Expenses (YTD)', value: formatINR(s.totalExpensePaise) },
        { label: 'Net Surplus / (Deficit)', value: formatINR(s.surplusPaise) },
        { label: 'Dues Receivable (Aggregate)', value: formatINR(s.receivablePaise) },
      ],
      sections: [
        {
          heading: 'Expenses by Category',
          lines: Object.entries(s.expensesByAccount).map(([code, amt]) => ({
            col1: DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === code)?.nameEn || code,
            col2: formatINR(amt),
          })),
        },
        {
          heading: 'Income by Head',
          lines: Object.entries(s.incomeByAccount).map(([code, amt]) => ({
            col1: DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === code)?.nameEn || code,
            col2: formatINR(amt),
          })),
        },
      ],
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="year-end-pack.pdf"');
    res.send(buf);
  });

  return router;
}
