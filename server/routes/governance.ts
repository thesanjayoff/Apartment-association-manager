import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import {
  ALL_ROLES,
  PERMISSION_MATRIX,
  hasPermission,
  type Role,
} from '../../shared/modules/circles.js';
import { buildPoliteDueReminder, formatSmsUrl, formatWhatsAppUrl, generateIcsCalendar } from '../../shared/modules/reminders.js';
import { computeFlatBalancePaise, computeSummaryFinances, computeTrialBalance, formatINR } from '../../shared/modules/ledger.js';
import { maskAccountNumber, maskPhoneNumber, validateMagicBytes } from '../../shared/security.js';
import { APP_CONFIG } from '../../shared/config.js';
import { appendAuditLog, verifyAuditChain } from '../audit.js';
import { encryptBuffer, generateId, sha256 } from '../crypto.js';
import { BACKUP_DIR, UPLOAD_DIR } from '../db.js';
import { getLedgerEvents, verifyLedgerHashChain } from '../ledgerService.js';
import { getAiConfig, runLocalAiDraft } from '../aiHelper.js';
import { requirePerm } from '../middleware.js';

export function createGovernanceRouter(db: DatabaseSync) {
  const router = Router();

  // ---------------- DASHBOARD ----------------
  router.get('/dashboard', (req, res) => {
    const auth = req.auth!;
    const assocId = auth.associationId;
    const assoc = db.prepare('SELECT * FROM associations WHERE id = ?').get(assocId) as Record<string, unknown>;
    const events = getLedgerEvents(db, assocId);
    const summary = computeSummaryFinances(events);
    const totalBilled = events.filter((e) => e.entryType === 'charge').reduce((s, e) => s + e.amountPaise, 0);
    const totalCollected = events.filter((e) => e.entryType === 'payment').reduce((s, e) => s + e.amountPaise, 0);
    const collectionRatePct = totalBilled > 0 ? Math.min(100, Math.round((totalCollected / totalBilled) * 1000) / 10) : 0;

    let myFlat: Record<string, unknown> | null = null;
    let myBalancePaise = 0;
    if (auth.flatId) {
      myFlat = db.prepare('SELECT id, unit_number, flat_type, area_sqft FROM flats WHERE id = ?').get(auth.flatId) as Record<string, unknown>;
      myBalancePaise = computeFlatBalancePaise(events, auth.flatId);
    }

    const totalFlats = (db.prepare('SELECT COUNT(*) as c FROM flats WHERE association_id = ? AND active = 1').get(assocId) as { c: number }).c;
    const recentNotices = db
      .prepare(
        `SELECT n.id, n.title, n.title_ta, n.priority, n.created_at,
                (SELECT COUNT(*) FROM notice_acks na WHERE na.notice_id = n.id) as ack_count
         FROM notices n WHERE n.association_id = ? AND n.archived = 0
         ORDER BY CASE WHEN n.priority='emergency' THEN 0 ELSE 1 END, n.created_at DESC LIMIT 3`
      )
      .all(assocId);

    const openComplaints = (db
      .prepare(`SELECT COUNT(*) as c FROM complaints WHERE association_id = ? AND is_private = 0 AND status NOT IN ('resolved', 'closed')`)
      .get(assocId) as { c: number }).c;
    const pendingApprovals = (db
      .prepare(`SELECT COUNT(*) as c FROM approval_requests WHERE association_id = ? AND status = 'pending'`)
      .get(assocId) as { c: number }).c;

    const upcomingRenewals = db
      .prepare(`SELECT id, title, end_date, visits_promised, visits_delivered FROM contracts WHERE association_id = ? AND status = 'active' ORDER BY end_date ASC LIMIT 3`)
      .all(assocId);
    const nextMeeting = db
      .prepare(`SELECT id, title, title_ta, meeting_date, start_time, location FROM meetings WHERE association_id = ? AND status = 'scheduled' ORDER BY meeting_date ASC LIMIT 1`)
      .get(assocId);
    const reminders = db
      .prepare(`SELECT * FROM reminders WHERE association_id = ? AND status = 'active' ORDER BY due_date ASC LIMIT 4`)
      .all(assocId);

    res.json({
      association: {
        id: assoc.id,
        name: assoc.name,
        nameTa: assoc.name_ta,
        upiId: assoc.upi_id,
        totalFlats,
      },
      myFlat,
      myBalancePaise,
      summary: {
        cashAndBankPaise: summary.cashAndBankPaise,
        operatingBankPaise: summary.operatingBankPaise,
        sinkingFundPaise: summary.sinkingFundPaise,
        corpusFundPaise: summary.corpusFundPaise,
        totalIncomePaise: summary.totalIncomePaise,
        totalExpensePaise: summary.totalExpensePaise,
        collectionRatePct,
      },
      recentNotices,
      openComplaints,
      pendingApprovals,
      upcomingRenewals,
      nextMeeting,
      reminders,
    });
  });

  // ---------------- ASSOCIATION PROFILE & PERMISSION MATRIX ----------------
  router.get('/association', (req, res) => {
    const assoc = db.prepare('SELECT * FROM associations WHERE id = ?').get(req.auth!.associationId);
    res.json({ association: assoc, appConfig: APP_CONFIG });
  });

  router.put('/association', requirePerm('association.manage'), (req, res) => {
    const b = req.body || {};
    const cur = db.prepare('SELECT * FROM associations WHERE id = ?').get(req.auth!.associationId) as Record<string, unknown>;
    const maskedAcc = b.bankAccountNumber ? maskAccountNumber(String(b.bankAccountNumber)) : cur.bank_account_number_masked;
    db.prepare(
      `UPDATE associations SET name = ?, name_ta = ?, address = ?, registration_no = ?, registration_act = ?,
       bank_name = ?, bank_account_holder = ?, bank_account_number_masked = ?, bank_ifsc = ?, upi_id = ?,
       expense_approval_threshold_paise = ?, quiet_hours_start = ?, quiet_hours_end = ?
       WHERE id = ?`
    ).run(
      String(b.name ?? cur.name), String(b.nameTa ?? cur.name_ta ?? ''), String(b.address ?? cur.address ?? ''),
      String(b.registrationNo ?? cur.registration_no ?? ''), String(b.registrationAct ?? cur.registration_act ?? ''),
      String(b.bankName ?? cur.bank_name ?? ''), String(b.bankAccountHolder ?? cur.bank_account_holder ?? ''),
      String(maskedAcc ?? ''), String(b.bankIfsc ?? cur.bank_ifsc ?? ''), String(b.upiId ?? cur.upi_id ?? ''),
      Number(b.expenseApprovalThresholdPaise ?? cur.expense_approval_threshold_paise),
      Number(b.quietHoursStart ?? cur.quiet_hours_start), Number(b.quietHoursEnd ?? cur.quiet_hours_end),
      req.auth!.associationId
    );
    appendAuditLog(db, {
      associationId: req.auth!.associationId, action: 'association.updated',
      actorId: req.auth!.userId, actorRole: req.auth!.role,
      summary: 'Updated association profile & governance rules.',
    });
    res.json({ ok: true });
  });

  router.get('/permissions', (_req, res) => {
    res.json({ roles: ALL_ROLES, matrix: PERMISSION_MATRIX });
  });

  // ---------------- FLATS, RESIDENTS, OCCUPANCY & INVITES ----------------
  router.get('/flats', (req, res) => {
    const auth = req.auth!;
    const canSeeAll = hasPermission(auth.role, 'flats.read_all');
    const canSeeContacts = hasPermission(auth.role, 'residents.contact_private');

    const rows = (canSeeAll
      ? db.prepare(`SELECT f.*, b.name as block_name FROM flats f LEFT JOIN blocks b ON b.id = f.block_id WHERE f.association_id = ? AND f.active = 1 ORDER BY f.unit_number`).all(auth.associationId)
      : auth.flatId
        ? db.prepare(`SELECT f.*, b.name as block_name FROM flats f LEFT JOIN blocks b ON b.id = f.block_id WHERE f.id = ?`).all(auth.flatId)
        : []) as Array<Record<string, unknown>>;

    const sanitized = rows.map((f) => {
      const isSelf = auth.flatId === String(f.id);
      const showRawPhone = isSelf || (canSeeContacts && Boolean(f.consent_show_phone));
      return {
        id: f.id,
        unitNumber: f.unit_number,
        blockName: f.block_name,
        floor: f.floor,
        areaSqft: f.area_sqft,
        flatType: f.flat_type,
        parkingSlots: f.parking_slots,
        occupancyStatus: f.occupancy_status,
        ownerName: f.owner_name,
        tenantName: f.tenant_name,
        residentCount: f.resident_count,
        vehicleNumbers: isSelf || canSeeContacts ? f.vehicle_numbers : null,
        ownerPhone: showRawPhone ? f.owner_phone : maskPhoneNumber(f.owner_phone ? String(f.owner_phone) : null),
        tenantPhone: showRawPhone ? f.tenant_phone : maskPhoneNumber(f.tenant_phone ? String(f.tenant_phone) : null),
        consentShowPhone: Boolean(f.consent_show_phone),
        moveInDate: f.move_in_date,
      };
    });

    res.json({ flats: sanitized });
  });

  // Consent-logged phone number reveal
  router.post('/flats/:id/reveal-contact', requirePerm('residents.contact_private'), (req, res) => {
    const auth = req.auth!;
    const flat = db.prepare('SELECT id, unit_number, owner_phone, tenant_phone, emergency_contact_name, emergency_contact_phone, consent_show_phone FROM flats WHERE id = ? AND association_id = ?').get(
      String(req.params.id), auth.associationId
    ) as Record<string, unknown> | undefined;
    if (!flat) {
      res.status(404).json({ error: 'Flat not found' });
      return;
    }
    const reason = String(req.body?.reason || 'Association communication');
    db.prepare(
      `INSERT INTO consent_logs (id, association_id, viewer_id, target_flat_id, field, reason, logged_at) VALUES (?, ?, ?, ?, 'phone', ?, ?)`
    ).run(generateId('csl'), auth.associationId, auth.userId, String(flat.id), reason, new Date().toISOString());
    appendAuditLog(db, {
      associationId: auth.associationId, action: 'privacy.contact_revealed',
      actorId: auth.userId, actorRole: auth.role, entityType: 'flat', entityId: String(flat.id),
      summary: `Viewed contact for Flat ${flat.unit_number} (reason: ${reason})`,
    });
    res.json({
      ownerPhone: flat.owner_phone,
      tenantPhone: flat.tenant_phone,
      emergencyContactName: flat.emergency_contact_name,
      emergencyContactPhone: flat.emergency_contact_phone,
    });
  });

  router.post('/flats/:id/occupancy', requirePerm('flats.manage'), (req, res) => {
    const b = req.body || {};
    const flatId = String(req.params.id);
    const assocId = req.auth!.associationId;
    const now = new Date().toISOString();
    // Preserve prior occupancy history
    db.prepare(
      `UPDATE flat_occupancies SET move_out_date = COALESCE(move_out_date, ?) WHERE flat_id = ? AND association_id = ? AND move_out_date IS NULL`
    ).run(String(b.moveInDate || now.slice(0, 10)), flatId, assocId);

    db.prepare(
      `INSERT INTO flat_occupancies (id, association_id, flat_id, occupancy_type, occupant_name, move_in_date, deposit_paise, vehicle_sticker, handover_notes, recorded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      generateId('occ'), assocId, flatId, String(b.occupancyType || 'tenant'), String(b.occupantName || ''),
      String(b.moveInDate || now.slice(0, 10)), Number(b.depositPaise || 0),
      b.vehicleSticker || null, b.handoverNotes || '', req.auth!.userId, now
    );
    if (b.occupancyType === 'tenant') {
      db.prepare(`UPDATE flats SET occupancy_status = 'tenant_occupied', tenant_name = ?, move_in_date = ? WHERE id = ? AND association_id = ?`).run(
        String(b.occupantName), String(b.moveInDate || now.slice(0, 10)), flatId, assocId
      );
    } else {
      db.prepare(`UPDATE flats SET occupancy_status = 'owner_occupied', owner_name = ?, tenant_name = NULL, move_in_date = ? WHERE id = ? AND association_id = ?`).run(
        String(b.occupantName), String(b.moveInDate || now.slice(0, 10)), flatId, assocId
      );
    }
    res.status(201).json({ ok: true });
  });

  // Bulk import flats from CSV
  router.post('/flats/import', requirePerm('flats.manage'), (req, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const assocId = req.auth!.associationId;
    let imported = 0;
    for (const r of rows.slice(0, 500)) {
      if (!r.unitNumber) continue;
      db.prepare(
        `INSERT OR IGNORE INTO flats (id, association_id, unit_number, floor, area_sqft, flat_type, owner_name, owner_phone, resident_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        generateId('flat'), assocId, String(r.unitNumber).trim(),
        Number(r.floor) || 1, Number(r.areaSqft) || 1000, String(r.flatType || '2BHK'),
        String(r.ownerName || 'Resident'), r.ownerPhone ? String(r.ownerPhone) : null, Number(r.residentCount) || 2
      );
      imported++;
    }
    res.status(201).json({ imported });
  });

  router.post('/invites', requirePerm('flats.manage'), async (req, res) => {
    const b = req.body || {};
    const code = `KK-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
    db.prepare(
      `INSERT INTO invite_codes (code, association_id, flat_id, role, occupancy_type, expires_at, max_uses, uses, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(code, req.auth!.associationId, b.flatId || null, String(b.role || 'resident'), String(b.occupancyType || 'owner'), expiresAt, Number(b.maxUses) || 5, req.auth!.userId, new Date().toISOString());
    const qrDataUrl = await QRCode.toDataURL(`KUZHU-INVITE:${code}`, { width: 180, margin: 1 });
    res.status(201).json({ code, expiresAt, qrDataUrl });
  });

  router.get('/members', requirePerm('association.manage'), (req, res) => {
    const rows = db
      .prepare(
        `SELECT m.id, m.role, m.occupancy_type, m.verified, m.term_start, m.term_end,
                u.id as user_id, u.name, u.email, f.unit_number
         FROM memberships m
         JOIN users u ON u.id = m.user_id
         LEFT JOIN flats f ON f.id = m.flat_id
         WHERE m.association_id = ? AND m.active = 1 ORDER BY m.role, u.name`
      )
      .all(req.auth!.associationId);
    res.json({ members: rows });
  });

  router.put('/members/:id/role', requirePerm('association.manage'), (req, res) => {
    const newRole = String(req.body?.role || '') as Role;
    const memberId = String(req.params.id);
    if (!ALL_ROLES.includes(newRole)) {
      res.status(400).json({ error: 'Invalid role' });
      return;
    }
    db.prepare('UPDATE memberships SET role = ? WHERE id = ? AND association_id = ?').run(newRole, memberId, req.auth!.associationId);
    appendAuditLog(db, {
      associationId: req.auth!.associationId, action: 'member.role_changed',
      actorId: req.auth!.userId, actorRole: req.auth!.role, entityType: 'membership', entityId: memberId,
      summary: `Changed membership ${memberId} role to ${newRole}`,
    });
    res.json({ ok: true });
  });

  // ---------------- MEETINGS, RESOLUTIONS, BYLAWS & COMPLIANCE ----------------
  router.get('/meetings', requirePerm('notices.read'), (req, res) => {
    const assocId = req.auth!.associationId;
    const meetings = db.prepare('SELECT * FROM meetings WHERE association_id = ? ORDER BY meeting_date DESC').all(assocId);
    const resolutions = db.prepare('SELECT * FROM resolutions WHERE association_id = ? ORDER BY decided_at DESC').all(assocId);
    const bylaws = db.prepare('SELECT * FROM bylaws WHERE association_id = ? ORDER BY section ASC').all(assocId);
    const compliance = db.prepare('SELECT * FROM compliance_items WHERE association_id = ? ORDER BY due_date ASC').all(assocId);
    res.json({ meetings, resolutions, bylaws, compliance });
  });

  router.post('/meetings', requirePerm('meetings.manage'), (req, res) => {
    const b = req.body || {};
    const id = generateId('mtg');
    db.prepare(
      `INSERT INTO meetings (id, association_id, kind, title, title_ta, meeting_date, start_time, end_time, location, agenda, quorum_required, attended_count, minutes, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id, req.auth!.associationId, String(b.kind || 'committee'), String(b.title), b.titleTa || null,
      String(b.meetingDate), String(b.startTime || '18:00'), String(b.endTime || '19:30'),
      b.location || 'Clubhouse Hall', b.agenda || '', Number(b.quorumRequired) || 10,
      Number(b.attendedCount) || 0, b.minutes || '', String(b.status || 'scheduled'),
      req.auth!.userId, new Date().toISOString()
    );
    res.status(201).json({ id });
  });

  router.post('/resolutions', requirePerm('meetings.manage'), (req, res) => {
    const b = req.body || {};
    const id = generateId('res');
    db.prepare(
      `INSERT INTO resolutions (id, association_id, meeting_id, ref_no, title, title_ta, body, category, linked_record_type, linked_record_id, action_owner, due_date, status, decided_at, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
    ).run(
      id, req.auth!.associationId, b.meetingId || null,
      String(b.refNo || `RES-${Date.now().toString().slice(-4)}`), String(b.title), b.titleTa || null,
      String(b.body || ''), String(b.category || 'governance'),
      b.linkedRecordType || null, b.linkedRecordId || null, b.actionOwner || null,
      b.dueDate || null, String(b.decidedAt || new Date().toISOString().slice(0, 10)), req.auth!.userId
    );
    appendAuditLog(db, {
      associationId: req.auth!.associationId, action: 'resolution.recorded',
      actorId: req.auth!.userId, actorRole: req.auth!.role, entityType: 'resolution', entityId: id,
      summary: `Recorded immutable resolution: ${b.title}`,
    });
    res.status(201).json({ id });
  });

  router.get('/meetings/calendar.ics', requirePerm('notices.read'), (req, res) => {
    const assoc = db.prepare('SELECT name FROM associations WHERE id = ?').get(req.auth!.associationId) as { name: string };
    const meetings = db.prepare('SELECT * FROM meetings WHERE association_id = ?').all(req.auth!.associationId) as Array<Record<string, unknown>>;
    const ics = generateIcsCalendar(
      `${assoc.name} — Meetings`,
      meetings.map((m) => ({
        uid: `${m.id}@kuzhu-kanakku`,
        summary: String(m.title),
        description: String(m.agenda || ''),
        location: String(m.location || ''),
        startIso: `${m.meeting_date}T${m.start_time}:00+05:30`,
        endIso: `${m.meeting_date}T${m.end_time}:00+05:30`,
      }))
    );
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="meetings.ics"');
    res.send(ics);
  });

  // ---------------- REMINDERS (Polite Click-to-Chat!) ----------------
  router.get('/reminders', (req, res) => {
    const rows = db.prepare('SELECT * FROM reminders WHERE association_id = ? ORDER BY due_date ASC').all(req.auth!.associationId);
    res.json({ reminders: rows });
  });

  router.post('/reminders/dues-link', requirePerm('receipts.record'), (req, res) => {
    const auth = req.auth!;
    const { flatId, lang } = req.body || {};
    const assoc = db.prepare('SELECT name, upi_id FROM associations WHERE id = ?').get(auth.associationId) as { name: string; upi_id: string };
    const flat = db.prepare('SELECT id, unit_number, owner_name, tenant_name, owner_phone, tenant_phone FROM flats WHERE id = ? AND association_id = ?').get(String(flatId), auth.associationId) as Record<string, unknown> | undefined;
    if (!flat) {
      res.status(404).json({ error: 'Flat not found' });
      return;
    }
    const events = getLedgerEvents(db, auth.associationId, String(flat.id));
    const bal = computeFlatBalancePaise(events, String(flat.id));
    const text = buildPoliteDueReminder({
      lang: lang === 'ta' ? 'ta' : 'en',
      associationName: assoc.name,
      flatNumber: String(flat.unit_number),
      residentName: String(flat.tenant_name || flat.owner_name),
      amountFormatted: formatINR(Math.max(0, bal)),
      periodLabel: new Date().toISOString().slice(0, 7),
      upiId: assoc.upi_id,
    });
    const phone = String(flat.tenant_phone || flat.owner_phone || '');
    res.json({
      text,
      whatsappUrl: formatWhatsAppUrl(phone, text),
      smsUrl: formatSmsUrl(phone, text),
    });
  });

  // ---------------- PERIOD LOCKS & TREASURER HANDOVER ----------------
  router.get('/period-locks', requirePerm('finance.summary_read'), (req, res) => {
    const rows = db.prepare('SELECT * FROM period_locks WHERE association_id = ? ORDER BY locked_to DESC').all(req.auth!.associationId) as Array<Record<string, unknown>>;
    res.json({ locks: rows.map((r) => ({ ...r, checklist: r.checklist_json ? JSON.parse(String(r.checklist_json)) : [] })) });
  });

  router.post('/period-locks/handover', requirePerm('period.lock_handover'), (req, res) => {
    const auth = req.auth!;
    const b = req.body || {};
    const events = getLedgerEvents(db, auth.associationId);
    const s = computeSummaryFinances(events);
    const id = generateId('lck');
    db.prepare(
      `INSERT INTO period_locks (
        id, association_id, period_label, locked_from, locked_to, locked_by,
        outgoing_treasurer, incoming_treasurer, opening_bank_paise, closing_bank_paise, closing_cash_paise,
        handover_notes, checklist_json, locked_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id, auth.associationId, String(b.periodLabel), String(b.lockedFrom), String(b.lockedTo),
      auth.userId, String(b.outgoingTreasurer || auth.name), String(b.incomingTreasurer || ''),
      Number(b.openingBankPaise || 0), s.operatingBankPaise, s.cashInHandPaise,
      String(b.handoverNotes || ''), JSON.stringify(b.checklist || []), new Date().toISOString()
    );
    appendAuditLog(db, {
      associationId: auth.associationId, action: 'period.locked_handover',
      actorId: auth.userId, actorRole: auth.role, entityType: 'period_lock', entityId: id,
      summary: `Locked period ${b.periodLabel} (${b.lockedFrom} to ${b.lockedTo}) and generated treasurer handover.`,
    });
    res.status(201).json({ id, closingBankPaise: s.operatingBankPaise, closingCashPaise: s.cashInHandPaise });
  });

  // ---------------- SAFE UPLOADS (Magic bytes + Size + SHA-256) ----------------
  router.post('/uploads', (req, res) => {
    const { fileName, mimeType, dataBase64, purpose } = req.body || {};
    if (!dataBase64 || !mimeType) {
      res.status(400).json({ error: 'fileName, mimeType, and dataBase64 are required.' });
      return;
    }
    if (!(APP_CONFIG.allowedUploadTypes as readonly string[]).includes(String(mimeType))) {
      res.status(400).json({ error: `Unsupported file type: ${mimeType}` });
      return;
    }
    const buf = Buffer.from(String(dataBase64), 'base64');
    if (buf.length > APP_CONFIG.maxUploadBytes) {
      res.status(413).json({ error: 'File exceeds 5 MB limit.' });
      return;
    }
    if (!validateMagicBytes(buf, String(mimeType))) {
      res.status(400).json({ error: 'File content does not match declared MIME type.' });
      return;
    }
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const id = generateId('upl');
    const ext = path.extname(String(fileName || 'file')).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10) || '.bin';
    const storedName = `${id}${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, storedName), buf);
    const hash = sha256(buf);
    db.prepare(
      `INSERT INTO uploads (id, association_id, original_name, stored_name, mime_type, size_bytes, sha256, purpose, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, req.auth!.associationId, String(fileName || storedName).slice(0, 120), storedName, String(mimeType), buf.length, hash, String(purpose || 'attachment'), req.auth!.userId, new Date().toISOString());
    res.status(201).json({ id, sha256: hash, sizeBytes: buf.length });
  });

  // ---------------- AUDIT, BACKUPS, DPDP PRIVACY & DELETION ----------------
  router.get('/audit', requirePerm('audit.read'), (req, res) => {
    const logs = db
      .prepare(`SELECT al.*, u.name as actor_name FROM audit_logs al LEFT JOIN users u ON u.id = al.actor_id WHERE al.association_id = ? ORDER BY al.seq DESC LIMIT 120`)
      .all(req.auth!.associationId);
    const auditChain = verifyAuditChain(db, req.auth!.associationId);
    const ledgerChain = verifyLedgerHashChain(db, req.auth!.associationId);
    res.json({ logs, auditChain, ledgerChain });
  });

  router.get('/reports/privacy-export', (req, res) => {
    const auth = req.auth!;
    const user = db.prepare('SELECT id, email, phone, name, preferred_lang, created_at FROM users WHERE id = ?').get(auth.userId);
    const memberships = db.prepare('SELECT association_id, flat_id, role, occupancy_type FROM memberships WHERE user_id = ?').all(auth.userId);
    const myFlat = auth.flatId ? db.prepare('SELECT * FROM flats WHERE id = ?').get(auth.flatId) : null;
    const myReceipts = auth.flatId ? db.prepare('SELECT * FROM receipts WHERE flat_id = ?').all(auth.flatId) : [];
    const myComplaints = db.prepare('SELECT id, category, title, status, created_at FROM complaints WHERE created_by = ?').all(auth.userId);
    res.json({ exportedAt: new Date().toISOString(), user, memberships, myFlat, myReceipts, myComplaints });
  });

  router.post('/reports/deletion-request', (req, res) => {
    const auth = req.auth!;
    if (req.body?.confirm !== 'DELETE_MY_PROFILE') {
      res.status(400).json({ error: 'Type DELETE_MY_PROFILE to confirm soft deletion of non-financial personal fields.' });
      return;
    }
    // Preserve immutable financial ledger while anonymizing personal contact data (DPDP compliance!)
    db.prepare(`UPDATE users SET name = 'Deleted Member', phone = NULL, email = ?, active = 0, deleted_at = ? WHERE id = ?`).run(
      `deleted_${auth.userId}@local.invalid`, new Date().toISOString(), auth.userId
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(auth.userId);
    appendAuditLog(db, {
      associationId: auth.associationId, action: 'privacy.user_deleted',
      actorId: auth.userId, actorRole: auth.role,
      summary: 'User exercised DPDP deletion right (personal data anonymized; statutory financial events retained).',
    });
    res.clearCookie('kk_session');
    res.json({ ok: true, note: 'Personal profile removed. Immutable financial ledger events remain anonymized for audit integrity.' });
  });

  router.post('/backups/create', requirePerm('backups.manage'), (req, res) => {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const assocId = req.auth!.associationId;
    const payload = JSON.stringify({
      exportedAt: new Date().toISOString(),
      association: db.prepare('SELECT * FROM associations WHERE id = ?').get(assocId),
      flats: db.prepare('SELECT * FROM flats WHERE association_id = ?').all(assocId),
      ledgerEvents: getLedgerEvents(db, assocId),
      receipts: db.prepare('SELECT * FROM receipts WHERE association_id = ?').all(assocId),
      expenses: db.prepare('SELECT * FROM expenses WHERE association_id = ?').all(assocId),
      notices: db.prepare('SELECT * FROM notices WHERE association_id = ?').all(assocId),
      complaints: db.prepare('SELECT * FROM complaints WHERE association_id = ?').all(assocId),
      contracts: db.prepare('SELECT * FROM contracts WHERE association_id = ?').all(assocId),
      resolutions: db.prepare('SELECT * FROM resolutions WHERE association_id = ?').all(assocId),
    });
    const encrypted = encryptBuffer(Buffer.from(payload, 'utf-8'));
    const fileName = `kk-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.kkbk`;
    fs.writeFileSync(path.join(BACKUP_DIR, fileName), encrypted);
    appendAuditLog(db, {
      associationId: assocId, action: 'backup.created', actorId: req.auth!.userId, actorRole: req.auth!.role,
      summary: `Created AES-256-GCM encrypted backup (${fileName})`,
    });
    res.status(201).json({ fileName, sizeBytes: encrypted.length, algorithm: 'AES-256-GCM' });
  });

  // ---------------- OPTIONAL LOCAL AI HELPER ----------------
  router.get('/ai/status', (_req, res) => {
    const cfg = getAiConfig();
    res.json({ enabled: cfg.enabled, model: cfg.model, note: 'Optional local model helper. Off by default.' });
  });

  router.post('/ai/draft', requirePerm('ai.use'), async (req, res) => {
    try {
      const result = await runLocalAiDraft(
        req.body?.task === 'minutes_summary' ? 'minutes_summary' : req.body?.task === 'bill_extract' ? 'bill_extract' : 'notice',
        String(req.body?.input || ''),
        req.body?.lang === 'ta' ? 'ta' : 'en'
      );
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  // ---------------- PILOT & EVALUATION METRICS ----------------
  router.get('/evaluation/metrics', requirePerm('audit.read'), (req, res) => {
    const assocId = req.auth!.associationId;
    const events = getLedgerEvents(db, assocId);
    const tb = computeTrialBalance(events);
    const ledgerChain = verifyLedgerHashChain(db, assocId);
    const auditChain = verifyAuditChain(db, assocId);
    const flats = (db.prepare('SELECT COUNT(*) as c FROM flats WHERE association_id = ? AND active = 1').get(assocId) as { c: number }).c;
    const notices = db.prepare('SELECT id FROM notices WHERE association_id = ?').all(assocId) as Array<{ id: string }>;
    let avgAckPct = 0;
    if (notices.length > 0 && flats > 0) {
      const acks = notices.reduce((s, n) => s + (db.prepare('SELECT COUNT(*) as c FROM notice_acks WHERE notice_id = ?').get(n.id) as { c: number }).c, 0);
      avgAckPct = Math.round((acks / (notices.length * flats)) * 1000) / 10;
    }
    const complaints = db.prepare('SELECT created_at, resolved_at FROM complaints WHERE association_id = ?').all(assocId) as Array<{ created_at: string; resolved_at: string | null }>;
    const resolvedHrs = complaints
      .filter((c) => c.resolved_at)
      .map((c) => (new Date(c.resolved_at!).getTime() - new Date(c.created_at).getTime()) / 3600000)
      .sort((a, b) => a - b);
    const bankTotal = (db.prepare(`SELECT COUNT(*) as c FROM bank_transactions WHERE association_id = ? AND direction = 'credit'`).get(assocId) as { c: number }).c;
    const bankSuggested = (db.prepare(`SELECT COUNT(*) as c FROM bank_transactions WHERE association_id = ? AND direction = 'credit' AND suggested_flat_id IS NOT NULL`).get(assocId) as { c: number }).c;

    res.json({
      flats,
      ledgerEvents: events.length,
      trialBalanceOk: tb.isBalanced,
      ledgerChainValid: ledgerChain.valid,
      auditChainValid: auditChain.valid,
      noticeAvgAckPct: avgAckPct,
      complaintMedianResolutionHours: resolvedHrs.length ? Math.round(resolvedHrs[Math.floor(resolvedHrs.length / 2)] * 10) / 10 : null,
      bankCreditsTotal: bankTotal,
      bankCreditsSuggested: bankSuggested,
      thirdPartyTrackers: 0,
      pilotStatus: 'Live field pilot (2+ real associations for 3 months) & usability sessions are ready to collect; demo dataset metrics shown above.',
    });
  });

  return router;
}
