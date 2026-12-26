import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import QRCode from 'qrcode';
import { hasPermission } from '../../shared/modules/circles.js';
import { buildNoticeShareText, formatWhatsAppUrl, generateIcsCalendar } from '../../shared/modules/reminders.js';
import { parseRupeesToPaise } from '../../shared/modules/ledger.js';
import { appendAuditLog } from '../audit.js';
import { generateId } from '../crypto.js';
import { requirePerm } from '../middleware.js';

export function createOperationsRouter(db: DatabaseSync) {
  const router = Router();

  // ---------------- NOTICES & POLLS ----------------
  router.get('/notices', requirePerm('notices.read'), (req, res) => {
    const auth = req.auth!;
    const rows = db
      .prepare(
        `SELECT n.*, u.name as author_name,
                (SELECT COUNT(*) FROM notice_acks na WHERE na.notice_id = n.id) as ack_count
         FROM notices n LEFT JOIN users u ON u.id = n.published_by
         WHERE n.association_id = ?
         ORDER BY CASE WHEN n.priority = 'emergency' THEN 0 WHEN n.priority = 'urgent' THEN 1 ELSE 2 END, n.created_at DESC`
      )
      .all(auth.associationId) as Array<Record<string, unknown>>;

    const totalFlats = (db.prepare('SELECT COUNT(*) as c FROM flats WHERE association_id = ? AND active = 1').get(auth.associationId) as { c: number }).c;

    const myAcks = new Set(
      auth.flatId
        ? (db.prepare('SELECT notice_id FROM notice_acks WHERE flat_id = ?').all(auth.flatId) as Array<{ notice_id: string }>).map((r) => r.notice_id)
        : []
    );

    const visible = rows
      .filter((n) => {
        const aud = String(n.audience);
        if (aud === 'all') return true;
        if (aud === 'committee') return hasPermission(auth.role, 'notices.ack_details_read');
        if (aud === 'owners') return auth.occupancyType === 'owner' || hasPermission(auth.role, 'notices.publish');
        if (aud === 'tenants') return auth.occupancyType === 'tenant' || hasPermission(auth.role, 'notices.publish');
        return true;
      })
      .map((n) => ({
        ...n,
        seenByMe: myAcks.has(String(n.id)),
        totalFlats,
        emergencyContacts: n.emergency_contacts_json ? JSON.parse(String(n.emergency_contacts_json)) : null,
      }));

    res.json({ notices: visible });
  });

  router.post('/notices', requirePerm('notices.publish'), (req, res) => {
    const b = req.body || {};
    const id = generateId('ntc');
    db.prepare(
      `INSERT INTO notices (id, association_id, title, title_ta, body, body_ta, audience, block_id, priority, expires_at, emergency_contacts_json, published_by, archived, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(
      id, req.auth!.associationId, String(b.title || ''), b.titleTa || null,
      String(b.body || ''), b.bodyTa || null, String(b.audience || 'all'),
      b.blockId || null, String(b.priority || 'normal'), b.expiresAt || null,
      b.emergencyContacts ? JSON.stringify(b.emergencyContacts) : null,
      req.auth!.userId, new Date().toISOString()
    );
    appendAuditLog(db, {
      associationId: req.auth!.associationId, action: 'notice.published',
      actorId: req.auth!.userId, actorRole: req.auth!.role, entityType: 'notice', entityId: id,
      summary: `Published notice: ${b.title} (${b.priority || 'normal'})`,
    });
    res.status(201).json({ id });
  });

  router.post('/notices/:id/ack', requirePerm('notices.read'), (req, res) => {
    const auth = req.auth!;
    const flatKey = auth.flatId || `user:${auth.userId}`;
    db.prepare(
      `INSERT OR IGNORE INTO notice_acks (notice_id, flat_id, user_id, ack_at) VALUES (?, ?, ?, ?)`
    ).run(String(req.params.id), flatKey, auth.userId, new Date().toISOString());
    res.json({ ok: true });
  });

  router.get('/notices/:id/acks', requirePerm('notices.read'), (req, res) => {
    const auth = req.auth!;
    const assocId = auth.associationId;
    const noticeId = String(req.params.id);
    const blocks = db
      .prepare(
        `SELECT b.name as block_name, COUNT(f.id) as total_flats,
                SUM(CASE WHEN na.flat_id IS NOT NULL THEN 1 ELSE 0 END) as seen_flats
         FROM blocks b
         JOIN flats f ON f.block_id = b.id AND f.active = 1
         LEFT JOIN notice_acks na ON na.notice_id = ? AND na.flat_id = f.id
         WHERE b.association_id = ?
         GROUP BY b.id ORDER BY b.name`
      )
      .all(noticeId, assocId);

    const canSeePending = hasPermission(auth.role, 'notices.ack_details_read');
    const pendingFlats = canSeePending
      ? db
          .prepare(
            `SELECT f.id, f.unit_number FROM flats f
             LEFT JOIN notice_acks na ON na.notice_id = ? AND na.flat_id = f.id
             WHERE f.association_id = ? AND f.active = 1 AND na.flat_id IS NULL
             ORDER BY f.unit_number`
          )
          .all(noticeId, assocId)
      : [];

    const notice = db.prepare('SELECT title, title_ta, body, body_ta, priority FROM notices WHERE id = ? AND association_id = ?').get(noticeId, assocId) as Record<string, unknown> | undefined;
    const assoc = db.prepare('SELECT name FROM associations WHERE id = ?').get(assocId) as { name: string };
    const shareText = notice
      ? buildNoticeShareText({
          lang: req.query.lang === 'ta' ? 'ta' : 'en',
          associationName: assoc.name,
          title: String(req.query.lang === 'ta' && notice.title_ta ? notice.title_ta : notice.title),
          body: String(req.query.lang === 'ta' && notice.body_ta ? notice.body_ta : notice.body),
          priority: String(notice.priority),
        })
      : '';

    res.json({ blocks, pendingFlats, pendingHidden: !canSeePending, whatsappUrl: formatWhatsAppUrl('', shareText) });
  });

  // Polls (advisory only)
  router.get('/polls', requirePerm('notices.read'), (req, res) => {
    const auth = req.auth!;
    const rows = db.prepare('SELECT * FROM polls WHERE association_id = ? ORDER BY created_at DESC').all(auth.associationId) as Array<Record<string, unknown>>;
    const flatKey = auth.flatId || `user:${auth.userId}`;
    const result = rows.map((p) => {
      const options = JSON.parse(String(p.options_json)) as string[];
      const votes = db.prepare('SELECT option_index, COUNT(*) as count FROM poll_votes WHERE poll_id = ? GROUP BY option_index').all(String(p.id)) as Array<{ option_index: number; count: number }>;
      const counts = options.map((_, i) => votes.find((v) => v.option_index === i)?.count ?? 0);
      const myVote = db.prepare('SELECT option_index FROM poll_votes WHERE poll_id = ? AND flat_key = ?').get(String(p.id), flatKey) as { option_index: number } | undefined;
      return {
        ...p,
        options,
        counts,
        totalVotes: counts.reduce((a, b) => a + b, 0),
        myVote: myVote?.option_index ?? null,
        disclaimer: 'Advisory poll only. Does not replace statutory voting defined by your bylaws.',
      };
    });
    res.json({ polls: result });
  });

  router.post('/polls', requirePerm('polls.manage'), (req, res) => {
    const b = req.body || {};
    const options = Array.isArray(b.options) ? b.options.filter(Boolean) : [];
    if (!b.question || options.length < 2) {
      res.status(400).json({ error: 'Question and at least 2 options are required.' });
      return;
    }
    const id = generateId('poll');
    db.prepare(
      `INSERT INTO polls (id, association_id, question, question_ta, options_json, anonymous, one_per_flat, expires_at, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
    ).run(id, req.auth!.associationId, String(b.question), b.questionTa || null, JSON.stringify(options), b.anonymous === false ? 0 : 1, b.expiresAt || null, req.auth!.userId, new Date().toISOString());
    res.status(201).json({ id });
  });

  router.post('/polls/:id/vote', requirePerm('polls.vote'), (req, res) => {
    const auth = req.auth!;
    const flatKey = auth.flatId || `user:${auth.userId}`;
    const idx = Number(req.body?.optionIndex);
    const poll = db.prepare('SELECT options_json FROM polls WHERE id = ? AND association_id = ?').get(String(req.params.id), auth.associationId) as { options_json: string } | undefined;
    if (!poll) {
      res.status(404).json({ error: 'Poll not found' });
      return;
    }
    const options = JSON.parse(poll.options_json) as string[];
    if (!Number.isInteger(idx) || idx < 0 || idx >= options.length) {
      res.status(400).json({ error: 'Invalid option index.' });
      return;
    }
    db.prepare(
      `INSERT OR REPLACE INTO poll_votes (id, poll_id, flat_key, option_index, voted_at) VALUES (?, ?, ?, ?, ?)`
    ).run(generateId('pv'), String(req.params.id), flatKey, idx, new Date().toISOString());
    res.json({ ok: true });
  });

  // ---------------- COMPLAINTS & MEDIATION ----------------
  router.get('/complaints', requirePerm('complaints.create'), (req, res) => {
    const auth = req.auth!;
    const canSeePrivate = hasPermission(auth.role, 'complaints.private_read');
    const rows = db
      .prepare(
        `SELECT c.*, f.unit_number, v.name as vendor_name
         FROM complaints c
         LEFT JOIN flats f ON f.id = c.flat_id
         LEFT JOIN vendors v ON v.id = c.vendor_id
         WHERE c.association_id = ?
         ORDER BY c.created_at DESC`
      )
      .all(auth.associationId) as Array<Record<string, unknown>>;

    const filtered = rows
      .filter((c) => {
        if (!c.is_private) return true;
        // Private neighbour complaints strictly visible ONLY to complainant or designated office bearer!
        return canSeePrivate || String(c.created_by) === auth.userId;
      })
      .map((c) => ({
        ...c,
        // Mask complainant identity for anonymous complaints
        unit_number: c.is_anonymous ? 'Anonymous' : c.unit_number,
        created_by: c.is_anonymous && String(c.created_by) !== auth.userId ? null : c.created_by,
        overdue: Boolean(
          c.sla_due_at &&
            !['resolved', 'closed'].includes(String(c.status)) &&
            String(c.sla_due_at) < new Date().toISOString()
        ),
        timeline: db.prepare('SELECT status, actor_name, note, created_at FROM complaint_events WHERE complaint_id = ? ORDER BY created_at ASC').all(String(c.id)),
      }));

    res.json({ complaints: filtered });
  });

  router.get('/complaints/:id', requirePerm('complaints.create'), (req, res) => {
    const auth = req.auth!;
    const c = db.prepare('SELECT * FROM complaints WHERE id = ? AND association_id = ?').get(String(req.params.id), auth.associationId) as Record<string, unknown> | undefined;
    if (!c) {
      res.status(404).json({ error: 'Complaint not found' });
      return;
    }
    if (c.is_private && !hasPermission(auth.role, 'complaints.private_read') && String(c.created_by) !== auth.userId) {
      res.status(403).json({ error: 'Forbidden: private complaint.' });
      return;
    }
    res.json({
      complaint: c,
      timeline: db.prepare('SELECT status, actor_name, note, created_at FROM complaint_events WHERE complaint_id = ? ORDER BY created_at ASC').all(String(c.id)),
    });
  });

  router.post('/complaints', requirePerm('complaints.create'), (req, res) => {
    const b = req.body || {};
    const auth = req.auth!;
    const assoc = db.prepare('SELECT sla_hours_json FROM associations WHERE id = ?').get(auth.associationId) as { sla_hours_json: string };
    const slas = JSON.parse(assoc.sla_hours_json || '{"urgent":6,"high":24,"normal":72,"low":120}') as Record<string, number>;
    const urgency = ['urgent', 'high', 'normal', 'low'].includes(b.urgency) ? b.urgency : 'normal';
    const slaDueAt = new Date(Date.now() + (slas[urgency] || 72) * 3600 * 1000).toISOString();
    const id = generateId('cmp');
    const now = new Date().toISOString();
    const isAnon = Boolean(b.isAnonymous);
    const isPrivate = Boolean(b.isPrivate || ['noise', 'pets'].includes(String(b.category)));

    db.prepare(
      `INSERT INTO complaints (id, association_id, category, flat_id, location, title, description, voice_transcript, urgency, is_private, is_anonymous, status, sla_due_at, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`
    ).run(
      id, auth.associationId, String(b.category || 'other'),
      isAnon ? null : auth.flatId, b.location || null,
      String(b.title || 'Complaint'), String(b.description || ''),
      b.voiceTranscript || null, urgency, isPrivate ? 1 : 0, isAnon ? 1 : 0,
      slaDueAt, auth.userId, now, now
    );
    db.prepare(
      `INSERT INTO complaint_events (id, complaint_id, status, actor_id, actor_name, note, created_at)
       VALUES (?, ?, 'open', ?, ?, ?, ?)`
    ).run(generateId('cev'), id, isAnon ? null : auth.userId, isAnon ? 'Anonymous Resident' : auth.name, 'Complaint logged', now);
    res.status(201).json({ id, isPrivate, isAnonymous: isAnon, slaDueAt });
  });

  router.put('/complaints/:id/status', requirePerm('complaints.create'), (req, res) => {
    const auth = req.auth!;
    const c = db.prepare('SELECT * FROM complaints WHERE id = ? AND association_id = ?').get(String(req.params.id), auth.associationId) as Record<string, unknown> | undefined;
    if (!c) {
      res.status(404).json({ error: 'Complaint not found' });
      return;
    }
    const newStatus = String(req.body?.status || c.status);
    const canManage = hasPermission(auth.role, 'complaints.manage');
    const isOwnerClose = String(c.created_by) === auth.userId && ['closed', 'reopened'].includes(newStatus);
    if (!canManage && !isOwnerClose) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const now = new Date().toISOString();
    const costPaise = req.body?.workOrderCostInr ? parseRupeesToPaise(req.body.workOrderCostInr) : (c.work_order_cost_paise ? Number(c.work_order_cost_paise) : null);
    db.prepare(
      `UPDATE complaints SET status = ?, assigned_to = ?, vendor_id = ?, mediation_note = ?, agreed_outcome = ?,
       work_order_cost_paise = ?, proof_note = ?, resolved_at = COALESCE(?, resolved_at), closed_at = COALESCE(?, closed_at), updated_at = ?
       WHERE id = ?`
    ).run(
      newStatus,
      req.body?.assignedTo !== undefined ? String(req.body.assignedTo) : (c.assigned_to ? String(c.assigned_to) : null),
      req.body?.vendorId !== undefined ? String(req.body.vendorId) : (c.vendor_id ? String(c.vendor_id) : null),
      req.body?.mediationNote !== undefined ? String(req.body.mediationNote) : (c.mediation_note ? String(c.mediation_note) : null),
      req.body?.agreedOutcome !== undefined ? String(req.body.agreedOutcome) : (c.agreed_outcome ? String(c.agreed_outcome) : null),
      costPaise,
      req.body?.proofNote !== undefined ? String(req.body.proofNote) : (c.proof_note ? String(c.proof_note) : null),
      newStatus === 'resolved' ? now : null, newStatus === 'closed' ? now : null, now, String(c.id)
    );
    db.prepare(
      `INSERT INTO complaint_events (id, complaint_id, status, actor_id, actor_name, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(generateId('cev'), String(c.id), newStatus, auth.userId, auth.name, String(req.body?.note || `Status changed to ${newStatus}`), now);
    res.json({ ok: true, status: newStatus });
  });

  router.post('/complaints/:id/me-too', requirePerm('complaints.create'), (req, res) => {
    const auth = req.auth!;
    const flatKey = auth.flatId || auth.userId;
    const inserted = db
      .prepare(`INSERT OR IGNORE INTO complaint_me_too (complaint_id, flat_id, created_at) VALUES (?, ?, ?)`)
      .run(String(req.params.id), flatKey, new Date().toISOString());
    if (inserted.changes > 0) {
      db.prepare('UPDATE complaints SET me_too_count = me_too_count + 1 WHERE id = ? AND association_id = ?').run(String(req.params.id), auth.associationId);
    }
    res.json({ ok: true, incremented: inserted.changes > 0 });
  });

  // Aggregate AGM complaint stats (NO names of individuals!)
  router.get('/complaints/stats/aggregate', requirePerm('finance.summary_read'), (req, res) => {
    const assocId = req.auth!.associationId;
    const rows = db.prepare('SELECT category, status, created_at, resolved_at FROM complaints WHERE association_id = ?').all(assocId) as Array<{
      category: string;
      status: string;
      created_at: string;
      resolved_at: string | null;
    }>;
    const byCategory: Record<string, number> = {};
    const resolutionHours: number[] = [];
    for (const r of rows) {
      byCategory[r.category] = (byCategory[r.category] || 0) + 1;
      if (r.resolved_at) {
        const hrs = Math.max(0.1, (new Date(r.resolved_at).getTime() - new Date(r.created_at).getTime()) / 3600000);
        resolutionHours.push(hrs);
      }
    }
    resolutionHours.sort((a, b) => a - b);
    const medianResolutionHours =
      resolutionHours.length === 0 ? null : Math.round(resolutionHours[Math.floor(resolutionHours.length / 2)] * 10) / 10;
    res.json({
      total: rows.length,
      openCount: rows.filter((r) => !['resolved', 'closed'].includes(r.status)).length,
      byCategory,
      medianResolutionHours,
      note: 'Aggregate AGM statistics only. No individuals named.',
    });
  });

  // ---------------- CONTRACTS, ASSETS & QUOTES ----------------
  router.get('/contracts', requirePerm('finance.summary_read'), (req, res) => {
    const rows = db
      .prepare(
        `SELECT c.*, v.name as vendor_name
         FROM contracts c LEFT JOIN vendors v ON v.id = c.vendor_id
         WHERE c.association_id = ? ORDER BY c.end_date ASC`
      )
      .all(req.auth!.associationId);
    res.json({ contracts: rows });
  });

  router.post('/contracts', requirePerm('contracts.manage'), (req, res) => {
    const b = req.body || {};
    const id = generateId('ctr');
    db.prepare(
      `INSERT INTO contracts (id, association_id, vendor_id, service_type, title, start_date, end_date, cost_paise, payment_schedule, scope, visits_promised, visits_delivered, renewal_lead_days, proof_notes, status, resolution_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'active', ?)`
    ).run(
      id, req.auth!.associationId, b.vendorId || null, String(b.serviceType || 'other'), String(b.title),
      String(b.startDate), String(b.endDate), parseRupeesToPaise(b.costInr || 0),
      b.paymentSchedule || 'Quarterly', b.scope || '', Number(b.visitsPromised) || 12,
      Number(b.renewalLeadDays) || 30, b.proofNotes || '', b.resolutionId || null
    );
    res.status(201).json({ id });
  });

  router.put('/contracts/:id/visit', requirePerm('contracts.manage'), (req, res) => {
    db.prepare(
      `UPDATE contracts SET visits_delivered = visits_delivered + 1, proof_notes = COALESCE(?, proof_notes) WHERE id = ? AND association_id = ?`
    ).run(req.body?.proofNote ? String(req.body.proofNote) : null, String(req.params.id), req.auth!.associationId);
    res.json({ ok: true });
  });

  router.get('/assets', requirePerm('finance.summary_read'), (req, res) => {
    const assets = db.prepare('SELECT * FROM assets WHERE association_id = ? ORDER BY asset_code ASC').all(req.auth!.associationId) as Array<Record<string, unknown>>;
    const withLogs = assets.map((a) => ({
      ...a,
      logs: db.prepare('SELECT * FROM maintenance_logs WHERE asset_id = ? ORDER BY done_date DESC LIMIT 5').all(String(a.id)),
    }));
    res.json({ assets: withLogs });
  });

  router.post('/assets', requirePerm('assets.manage'), (req, res) => {
    const b = req.body || {};
    const id = generateId('ast');
    db.prepare(
      `INSERT INTO assets (id, association_id, asset_code, name, name_ta, category, location, purchase_date, warranty_until, amc_contract_id, next_service_date, service_notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id, req.auth!.associationId, String(b.assetCode), String(b.name), b.nameTa || null,
      String(b.category || 'other'), b.location || null, b.purchaseDate || null, b.warrantyUntil || null,
      b.amcContractId || null, b.nextServiceDate || null, b.serviceNotes || null
    );
    res.status(201).json({ id });
  });

  router.get('/assets/:id/qr', async (req, res) => {
    const a = db.prepare('SELECT id, asset_code, name, location FROM assets WHERE id = ? AND association_id = ?').get(String(req.params.id), req.auth!.associationId) as Record<string, unknown> | undefined;
    if (!a) {
      res.status(404).json({ error: 'Asset not found' });
      return;
    }
    const payload = `KK-ASSET:${a.asset_code}|${a.name}|${a.location || ''}`;
    const qrDataUrl = await QRCode.toDataURL(payload, { width: 220, margin: 2, color: { dark: '#134e4a', light: '#ffffff' } });
    res.json({ asset: a, qrDataUrl });
  });

  router.post('/assets/:id/maintenance', requirePerm('assets.manage'), (req, res) => {
    const b = req.body || {};
    const doneDate = String(b.doneDate || new Date().toISOString().slice(0, 10));
    db.prepare(
      `INSERT INTO maintenance_logs (id, asset_id, done_date, done_by, cost_paise, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(generateId('ml'), String(req.params.id), doneDate, String(b.doneBy || req.auth!.name), b.costInr ? parseRupeesToPaise(b.costInr) : 0, String(b.notes || ''), new Date().toISOString());
    db.prepare('UPDATE assets SET last_service_date = ?, next_service_date = COALESCE(?, next_service_date) WHERE id = ? AND association_id = ?').run(
      doneDate, b.nextServiceDate ? String(b.nextServiceDate) : null, String(req.params.id), req.auth!.associationId
    );
    res.status(201).json({ ok: true });
  });

  router.get('/quotes', requirePerm('contracts.manage'), (req, res) => {
    const rows = db.prepare('SELECT * FROM quotes WHERE association_id = ? ORDER BY job_title, amount_paise ASC').all(req.auth!.associationId);
    res.json({ quotes: rows });
  });

  router.post('/quotes', requirePerm('contracts.manage'), (req, res) => {
    const b = req.body || {};
    const id = generateId('quo');
    db.prepare(
      `INSERT INTO quotes (id, association_id, job_title, vendor_name, amount_paise, warranty_note, timeline_note, selected, resolution_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(id, req.auth!.associationId, String(b.jobTitle), String(b.vendorName), parseRupeesToPaise(b.amountInr), b.warrantyNote || '', b.timelineNote || '', b.resolutionId || null, new Date().toISOString());
    res.status(201).json({ id });
  });

  router.post('/quotes/:id/select', requirePerm('contracts.manage'), (req, res) => {
    const q = db.prepare('SELECT job_title FROM quotes WHERE id = ? AND association_id = ?').get(String(req.params.id), req.auth!.associationId) as { job_title: string } | undefined;
    if (!q) {
      res.status(404).json({ error: 'Quote not found' });
      return;
    }
    db.prepare('UPDATE quotes SET selected = 0 WHERE association_id = ? AND job_title = ?').run(req.auth!.associationId, q.job_title);
    db.prepare('UPDATE quotes SET selected = 1, resolution_id = COALESCE(?, resolution_id) WHERE id = ?').run(req.body?.resolutionId ? String(req.body.resolutionId) : null, String(req.params.id));
    res.json({ ok: true });
  });

  // ---------------- FACILITIES, VISITORS, MOVES & COMMUNITY ----------------
  router.get('/facilities', requirePerm('facilities.book'), (req, res) => {
    const facilities = db.prepare('SELECT * FROM facilities WHERE association_id = ? AND active = 1').all(req.auth!.associationId);
    const bookings = db
      .prepare(
        `SELECT fb.*, f.name as facility_name, fl.unit_number
         FROM facility_bookings fb
         JOIN facilities f ON f.id = fb.facility_id
         JOIN flats fl ON fl.id = fb.flat_id
         WHERE fb.association_id = ? AND fb.status = 'confirmed'
         ORDER BY fb.booking_date ASC, fb.start_time ASC`
      )
      .all(req.auth!.associationId);
    res.json({ facilities, bookings });
  });

  router.post('/facilities/bookings', requirePerm('facilities.book'), (req, res) => {
    const auth = req.auth!;
    const b = req.body || {};
    const fac = db.prepare('SELECT * FROM facilities WHERE id = ? AND association_id = ?').get(String(b.facilityId), auth.associationId) as Record<string, unknown> | undefined;
    if (!fac) {
      res.status(404).json({ error: 'Facility not found' });
      return;
    }
    const bookingDate = String(b.bookingDate || '');
    const startTime = String(b.startTime || '');
    const endTime = String(b.endTime || '');
    if (!bookingDate || !startTime || !endTime || startTime >= endTime) {
      res.status(400).json({ error: 'Valid date, start time, and end time are required.' });
      return;
    }
    // Conflict prevention check
    const conflict = db
      .prepare(
        `SELECT id FROM facility_bookings
         WHERE facility_id = ? AND booking_date = ? AND status = 'confirmed'
           AND NOT (end_time <= ? OR start_time >= ?)`
      )
      .get(String(fac.id), bookingDate, startTime, endTime);
    if (conflict) {
      res.status(409).json({ error: 'This time slot is already booked. Please choose another slot.' });
      return;
    }
    const flatId = auth.flatId || String(b.flatId || '');
    const id = generateId('fbk');
    db.prepare(
      `INSERT INTO facility_bookings (id, facility_id, association_id, flat_id, booked_by, booking_date, start_time, end_time, purpose, deposit_paise, charge_paise, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)`
    ).run(id, String(fac.id), auth.associationId, flatId, auth.userId, bookingDate, startTime, endTime, String(b.purpose || ''), Number(fac.deposit_paise), Number(fac.charge_paise), new Date().toISOString());
    res.status(201).json({ id });
  });

  router.get('/facilities/calendar.ics', requirePerm('facilities.book'), (req, res) => {
    const assoc = db.prepare('SELECT name FROM associations WHERE id = ?').get(req.auth!.associationId) as { name: string };
    const bookings = db
      .prepare(
        `SELECT fb.*, f.name as facility_name, fl.unit_number
         FROM facility_bookings fb JOIN facilities f ON f.id = fb.facility_id JOIN flats fl ON fl.id = fb.flat_id
         WHERE fb.association_id = ? AND fb.status = 'confirmed'`
      )
      .all(req.auth!.associationId) as Array<Record<string, unknown>>;
    const ics = generateIcsCalendar(
      `${assoc.name} — Facilities`,
      bookings.map((b) => ({
        uid: `${b.id}@kuzhu-kanakku`,
        summary: `${b.facility_name} (${b.unit_number})`,
        description: String(b.purpose || ''),
        location: String(b.facility_name),
        startIso: `${b.booking_date}T${b.start_time}:00+05:30`,
        endIso: `${b.booking_date}T${b.end_time}:00+05:30`,
      }))
    );
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="facilities.ics"');
    res.send(ics);
  });

  router.get('/visitors', requirePerm('visitors.log'), (req, res) => {
    const auth = req.auth!;
    const canSeeAll = hasPermission(auth.role, 'flats.read_all');
    const rows = canSeeAll
      ? db.prepare(`SELECT v.*, f.unit_number FROM visitors v JOIN flats f ON f.id = v.flat_id WHERE v.association_id = ? ORDER BY v.created_at DESC LIMIT 60`).all(auth.associationId)
      : db.prepare(`SELECT v.*, f.unit_number FROM visitors v JOIN flats f ON f.id = v.flat_id WHERE v.association_id = ? AND v.flat_id = ? ORDER BY v.created_at DESC LIMIT 30`).all(auth.associationId, auth.flatId || '');
    const moveSlots = db.prepare(`SELECT m.*, f.unit_number FROM move_slots m JOIN flats f ON f.id = m.flat_id WHERE m.association_id = ? ORDER BY m.slot_date DESC LIMIT 20`).all(auth.associationId);
    const help = db.prepare('SELECT id, name, role, flat_ids_csv, valid_from, valid_until FROM domestic_help WHERE association_id = ? AND active = 1').all(auth.associationId);
    res.json({ visitors: rows, moveSlots, domesticHelp: help });
  });

  router.post('/visitors', requirePerm('visitors.log'), (req, res) => {
    const auth = req.auth!;
    const b = req.body || {};
    const flatId = auth.flatId || String(b.flatId || '');
    if (!flatId || !b.name) {
      res.status(400).json({ error: 'Name and flat are required.' });
      return;
    }
    const id = generateId('vis');
    const retention = new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    db.prepare(
      `INSERT INTO visitors (id, association_id, flat_id, name, kind, expected_time, gate_status, retention_until, logged_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pre_approved', ?, ?, ?)`
    ).run(id, auth.associationId, flatId, String(b.name).slice(0, 80), String(b.kind || 'visitor'), String(b.expectedTime || new Date().toISOString()), retention, auth.userId, new Date().toISOString());
    res.status(201).json({ id, retentionUntil: retention });
  });

  router.post('/move-slots', requirePerm('facilities.book'), (req, res) => {
    const auth = req.auth!;
    const b = req.body || {};
    const id = generateId('mov');
    db.prepare(
      `INSERT INTO move_slots (id, association_id, flat_id, move_type, slot_date, time_slot, lift_reserved, deposit_paise, sticker_no, checklist_notes, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`
    ).run(
      id, auth.associationId, auth.flatId || String(b.flatId), String(b.moveType || 'move_in'),
      String(b.slotDate), String(b.timeSlot || '09:00–13:00'), b.liftReserved === false ? 0 : 1,
      b.depositInr ? parseRupeesToPaise(b.depositInr) : 0, b.stickerNo || null, b.checklistNotes || null,
      auth.userId, new Date().toISOString()
    );
    res.status(201).json({ id });
  });

  // Community Sharing Board (tools, skills, lost & found, events)
  router.get('/community', requirePerm('community.post'), (req, res) => {
    const rows = db
      .prepare(`SELECT cp.*, u.name as author_name FROM community_posts cp LEFT JOIN users u ON u.id = cp.author_id WHERE cp.association_id = ? AND cp.status = 'active' ORDER BY cp.created_at DESC`)
      .all(req.auth!.associationId);
    res.json({ posts: rows });
  });

  router.post('/community', requirePerm('community.post'), (req, res) => {
    const auth = req.auth!;
    const b = req.body || {};
    const id = generateId('cp');
    db.prepare(
      `INSERT INTO community_posts (id, association_id, kind, title, body, flat_label, author_id, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`
    ).run(id, auth.associationId, String(b.kind || 'tools_skills'), String(b.title || ''), String(b.body || ''), String(b.flatLabel || ''), auth.userId, new Date().toISOString());
    res.status(201).json({ id });
  });

  router.delete('/community/:id', requirePerm('community.post'), (req, res) => {
    const auth = req.auth!;
    const post = db.prepare('SELECT author_id FROM community_posts WHERE id = ? AND association_id = ?').get(String(req.params.id), auth.associationId) as { author_id: string } | undefined;
    if (!post) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    if (post.author_id !== auth.userId && !hasPermission(auth.role, 'community.moderate')) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    db.prepare(`UPDATE community_posts SET status = 'removed' WHERE id = ?`).run(String(req.params.id));
    res.json({ ok: true });
  });

  return router;
}
