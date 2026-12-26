import type { DatabaseSync } from 'node:sqlite';
import { hashPassword, generateId } from './crypto.js';
import { appendAuditLog } from './audit.js';
import { appendLedgerEvent, nextReceiptNumber } from './ledgerService.js';
import { maskAccountNumber } from '../shared/security.js';
import { EXPENSE_CATEGORY_TO_ACCOUNT } from '../shared/modules/ledger.js';
import { suggestFlatMatchForCredit } from './bankParser.js';

export const DEMO_USERS = [
  { email: 'treasurer@kaveri.demo', phone: '9840000001', name: 'Meenakshi Sundaram', role: 'treasurer', flat: 'A-204', occupancy: 'owner' },
  { email: 'president@kaveri.demo', phone: '9840000002', name: 'Raghavan Iyer', role: 'president', flat: 'A-101', occupancy: 'owner' },
  { email: 'secretary@kaveri.demo', phone: '9840000003', name: 'Kavitha Natarajan', role: 'secretary', flat: 'B-302', occupancy: 'owner' },
  { email: 'committee@kaveri.demo', phone: '9840000004', name: 'Senthil Kumar', role: 'committee', flat: 'C-105', occupancy: 'owner' },
  { email: 'auditor@kaveri.demo', phone: '9840000005', name: 'CA Lakshmi Narayanan', role: 'auditor', flat: null, occupancy: 'external' },
  { email: 'resident@kaveri.demo', phone: '9840000006', name: 'Arun Prakash', role: 'resident', flat: 'B-204', occupancy: 'owner' },
  { email: 'tenant@kaveri.demo', phone: '9840000007', name: 'Priya Venkatesh', role: 'resident', flat: 'C-401', occupancy: 'tenant' },
  { email: 'staff@kaveri.demo', phone: '9840000008', name: 'Murugan S', role: 'staff', flat: null, occupancy: 'staff' },
  { email: 'admin@kaveri.demo', phone: '9840000009', name: 'Anandhi Raj', role: 'admin', flat: 'A-404', occupancy: 'owner' },
] as const;

export const DEMO_PASSWORD = 'demo';

const TAMIL_NAMES = [
  'Karthikeyan R', 'Revathi M', 'Suresh Babu', 'Latha Krishnan', 'Balamurugan S',
  'Vasanthi P', 'Prakash V', 'Gayathri N', 'Manikandan K', 'Sumathi T',
  'Venkataraman S', 'Deepa R', 'Selvakumar M', 'Padma G', 'Saravanan K',
  'Jayanthi B', 'Rajendran P', 'Usha Rani', 'Thirumavalavan V', 'Nandhini S',
  'Gopalakrishnan A', 'Shanthi D', 'Sivakumar M', 'Malathi K', 'Ramesh Babu',
  'Chitra R', 'Dinesh Kumar', 'Kalpana S', 'Muthukumar V', 'Geetha P',
  'Vijayanand K', 'Anitha M', 'Parthiban R', 'Sangeetha S', 'Subramanian N',
  'Kalyani V', 'Harish K', 'Meera T', 'Natarajan S', 'Bharathi R',
  'Ashok Kumar', 'Janaki M', 'Panneerselvam K', 'Vanitha S', 'Balaji R',
  'Sharmila P', 'Elango V', 'Karpagam N', 'Srinivasan K', 'Vimala D',
  'Yogesh S', 'Hema R', 'Thirugnanam M', 'Bhavani K', 'Kishore V',
  'Devi P', 'Aravind S', 'Radha M', 'Ganesh K', 'Sujatha R',
  'Lokesh V', 'Mythili N',
];

export function seedDemoIfEmpty(db: DatabaseSync): boolean {
  const existing = db.prepare('SELECT COUNT(*) as c FROM associations').get() as { c: number };
  if (existing.c > 0) return false;

  const now = new Date();
  const isoNow = now.toISOString();
  const assocId = 'assoc_kaveri';
  const assocId2 = 'assoc_marutham';

  // Primary 62-flat fictional association
  db.prepare(
    `INSERT INTO associations (
      id, name, name_ta, address, registration_no, registration_act,
      bank_name, bank_account_holder, bank_account_number_masked, bank_ifsc, upi_id,
      financial_year_start_month, expense_approval_threshold_paise, required_approvals_above_threshold,
      quiet_hours_start, quiet_hours_end, reminder_max_per_cycle, sla_hours_json,
      privacy_notice_en, privacy_notice_ta, starter_template_note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    assocId,
    'Kaveri Garden Apartments Association',
    'காவேரி கார்டன் அடுக்குமாடி சங்கம்',
    '14, Velachery Bypass Road, Chennai 600042 (Fictional Demo)',
    'TN/CHN/DEMO/2021-0482',
    'Tamil Nadu Societies / Apartment Ownership starter template — verify your applicable state act',
    'Indian Bank (Demo Branch)',
    'Kaveri Garden Apartments Association',
    maskAccountNumber('601234567890'),
    'IDIB000V099',
    'kaverigarden.demo@indianbk',
    4,
    1500000, // ₹15,000 threshold requires 2 office-bearer approvals
    2,
    21,
    8,
    2,
    JSON.stringify({ urgent: 6, high: 24, normal: 72, low: 120 }),
    'Under India’s DPDP Act, this association acts as Data Fiduciary for member data. Phone numbers are hidden by default, zero ads or trackers exist, no children’s photos are displayed, and full export/deletion requests are supported. Plain-language note — not legal advice.',
    'இந்தியாவின் DPDP சட்டத்தின்படி, உறுப்பினர் தரவிற்குச் சங்கமே தரவுப் பொறுப்பாளராக செயல்படுகிறது. தொலைபேசி எண்கள் இயல்பாக மறைக்கப்படும்; விளம்பரம் அல்லது கண்காணிப்பு இல்லை. இது சட்ட ஆலோசனை அல்ல.',
    'Starter bylaws template — check your registered bylaws and your state law with a qualified professional.',
    isoNow
  );

  // Secondary small fictional association to demonstrate multi-association membership
  db.prepare(
    `INSERT INTO associations (
      id, name, name_ta, address, registration_no, registration_act,
      bank_name, bank_account_holder, bank_account_number_masked, bank_ifsc, upi_id,
      created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    assocId2,
    'Marutham Enclave (6 Flats Demo)',
    'மருதம் என்கிளேவ் (6 வீடுகள் மாதிரி)',
    '8, Adyar 2nd Main Road, Chennai 600020 (Fictional)',
    'TN/CHN/DEMO/2024-0118',
    'Starter template — check your bylaws',
    'State Bank of India (Demo)',
    'Marutham Enclave Owners Association',
    maskAccountNumber('30987654321'),
    'SBIN0001234',
    'marutham.demo@sbi',
    isoNow
  );

  // Reusable circles (association, blocks, committee, sharing)
  const circles = [
    { id: 'cir_all', slug: 'all-residents', name: 'All Residents', nameTa: 'அனைத்து குடியிருப்பாளர்கள்', kind: 'association', vis: 'public_to_members' },
    { id: 'cir_comm', slug: 'committee', name: 'Managing Committee', nameTa: 'நிர்வாகக் குழு', kind: 'committee', vis: 'restricted' },
    { id: 'cir_share', slug: 'tools-skills', name: 'Neighbourhood Tools & Skills', nameTa: 'கருவிகள் & திறன் பகிர்வு', kind: 'sharing', vis: 'public_to_members' },
  ];
  for (const c of circles) {
    db.prepare('INSERT INTO circles (id, association_id, slug, name, name_ta, kind, visibility) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      c.id, assocId, c.slug, c.name, c.nameTa, c.kind, c.vis
    );
  }

  // Blocks (A: 22 flats, B: 20 flats, C: 20 flats = 62 flats total)
  const blockDefs = [
    { id: 'blk_a', name: 'Block A', floors: 6, layout: [4, 4, 4, 4, 4, 2] },
    { id: 'blk_b', name: 'Block B', floors: 5, layout: [4, 4, 4, 4, 4] },
    { id: 'blk_c', name: 'Block C', floors: 5, layout: [4, 4, 4, 4, 4] },
  ];
  const flatIdsByUnit: Record<string, string> = {};
  const allFlats: Array<{ id: string; unit: string; blockId: string; area: number; type: string; owner: string; tenant: string | null; isTenant: boolean }> = [];

  let nameIdx = 0;
  for (const blk of blockDefs) {
    db.prepare('INSERT INTO blocks (id, association_id, name, floors) VALUES (?, ?, ?, ?)').run(blk.id, assocId, blk.name, blk.floors);
    db.prepare('INSERT INTO circles (id, association_id, slug, name, name_ta, kind, visibility) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      `cir_${blk.id}`, assocId, `block-${blk.name.slice(-1).toLowerCase()}`, blk.name, `${blk.name} தொகுதி`, 'block', 'public_to_members'
    );
    const letter = blk.name.slice(-1);
    for (let fl = 1; fl <= blk.layout.length; fl++) {
      const count = blk.layout[fl - 1];
      for (let u = 1; u <= count; u++) {
        const unit = `${letter}-${fl}0${u}`;
        const id = `flat_${letter}${fl}0${u}`;
        const is3Bhk = u === 1 || u === 4;
        const area = is3Bhk ? 1380 : 1080;
        const flatType = is3Bhk ? '3BHK' : '2BHK';
        const isTenant = nameIdx % 4 === 2 || unit === 'C-401';
        const ownerName = unit === 'A-204' ? 'Meenakshi Sundaram'
          : unit === 'A-101' ? 'Raghavan Iyer'
          : unit === 'B-302' ? 'Kavitha Natarajan'
          : unit === 'C-105' ? 'Senthil Kumar'
          : unit === 'B-204' ? 'Arun Prakash'
          : unit === 'A-404' ? 'Anandhi Raj'
          : TAMIL_NAMES[nameIdx % TAMIL_NAMES.length];
        const tenantName = isTenant ? (unit === 'C-401' ? 'Priya Venkatesh' : TAMIL_NAMES[(nameIdx + 17) % TAMIL_NAMES.length]) : null;
        const phone = `9840${String(100000 + nameIdx * 137).slice(0, 6)}`;
        const veh = `TN-09-${letter}${fl}-${1000 + nameIdx * 13}`;

        db.prepare(
          `INSERT INTO flats (
            id, association_id, block_id, unit_number, floor, area_sqft, flat_type, parking_slots,
            occupancy_status, owner_name, owner_phone, owner_email, tenant_name, tenant_phone,
            resident_count, vehicle_numbers, emergency_contact_name, emergency_contact_phone,
            move_in_date, consent_show_phone, active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        ).run(
          id, assocId, blk.id, unit, fl, area, flatType,
          is3Bhk ? `C-${letter}${fl}${u}, B-${u}` : `C-${letter}${fl}${u}`,
          isTenant ? 'tenant_occupied' : 'owner_occupied',
          ownerName, phone, `${unit.toLowerCase()}@example.demo`,
          tenantName, isTenant ? `9841${String(200000 + nameIdx * 91).slice(0, 6)}` : null,
          is3Bhk ? 4 : 3, veh,
          `Family Contact (${unit})`, `9884${String(300000 + nameIdx * 53).slice(0, 6)}`,
          '2022-06-15', nameIdx % 3 === 0 ? 1 : 0
        );

        db.prepare(
          `INSERT INTO flat_occupancies (id, association_id, flat_id, occupancy_type, occupant_name, move_in_date, deposit_paise, vehicle_sticker, handover_notes, recorded_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          generateId('occ'), assocId, id, isTenant ? 'tenant' : 'owner',
          tenantName || ownerName, '2022-06-15', isTenant ? 1000000 : 0, `STK-${unit}`,
          'Initial demo occupancy record', 'usr_secretary', isoNow
        );

        flatIdsByUnit[unit] = id;
        allFlats.push({ id, unit, blockId: blk.id, area, type: flatType, owner: ownerName, tenant: tenantName, isTenant });
        nameIdx++;
      }
    }
  }

  // Secondary association flat
  db.prepare(`INSERT INTO flats (id, association_id, unit_number, floor, area_sqft, flat_type, owner_name, owner_phone, resident_count) VALUES (?, ?, ?, 1, 1150, '2BHK', 'Arun Prakash', '9840000006', 3)`).run(
    'flat_m101', assocId2, 'M-101'
  );

  // Users & Memberships (password: "demo")
  const pwHash = hashPassword(DEMO_PASSWORD);
  const userIdsByRole: Record<string, string> = {};
  for (const u of DEMO_USERS) {
    const uid = `usr_${u.role === 'resident' && u.occupancy === 'tenant' ? 'tenant' : u.role}`;
    userIdsByRole[uid] = uid;
    db.prepare(
      `INSERT INTO users (id, email, phone, name, password_hash, preferred_lang, mfa_enabled, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(uid, u.email, u.phone, u.name, pwHash, u.email.startsWith('tenant') ? 'ta' : 'en', u.role === 'treasurer' ? 1 : 0, isoNow);

    db.prepare(
      `INSERT INTO memberships (id, user_id, association_id, flat_id, role, occupancy_type, term_start, term_end, verified, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`
    ).run(
      generateId('mem'), uid, assocId, u.flat ? flatIdsByUnit[u.flat] : null,
      u.role, u.occupancy, '2025-04-01', '2027-03-31', isoNow
    );
  }
  // Give resident Arun Prakash membership in secondary association too
  db.prepare(
    `INSERT INTO memberships (id, user_id, association_id, flat_id, role, occupancy_type, verified, active, created_at)
     VALUES (?, 'usr_resident', ?, 'flat_m101', 'secretary', 'owner', 1, 1, ?)`
  ).run(generateId('mem'), assocId2, isoNow);

  // Invite code example
  db.prepare(
    `INSERT INTO invite_codes (code, association_id, flat_id, role, occupancy_type, expires_at, max_uses, uses, created_by, created_at)
     VALUES ('KAVERI-B205', ?, ?, 'resident', 'owner', '2027-06-30', 5, 0, 'usr_secretary', ?)`
  ).run(assocId, flatIdsByUnit['B-205'] || null, isoNow);

  // Meetings & Resolutions (linked to dues & lift AMC!)
  const meetingIdPrev = 'mtg_agm_2025';
  const meetingIdNext = 'mtg_agm_2027';
  db.prepare(
    `INSERT INTO meetings (id, association_id, kind, title, title_ta, meeting_date, start_time, end_time, location, agenda, quorum_required, attended_count, minutes, status, created_by, created_at)
     VALUES (?, ?, 'agm', ?, ?, '2025-04-12', '10:00', '12:30', 'Clubhouse Hall', ?, 20, 38, ?, 'completed', 'usr_secretary', ?)`
  ).run(
    meetingIdPrev, assocId,
    'Annual General Body Meeting 2025–26',
    'ஆண்டுப் பொதுக்குழு கூட்டம் 2025–26',
    '1. Approve FY 2024-25 accounts\n2. Revise monthly maintenance dues (mixed rate)\n3. Sinking fund contribution\n4. Lift AMC renewal review',
    'Quorum met (38/62 owners present). Unanimously approved FY 2025-26 maintenance rate of ₹2,500 base + ₹1/sq.ft area charge plus ₹400 sinking fund contribution. Approved ₹1,20,000 budget threshold cap with 2-bearer approval above ₹15,000.',
    isoNow
  );
  db.prepare(
    `INSERT INTO meetings (id, association_id, kind, title, title_ta, meeting_date, start_time, end_time, location, agenda, quorum_required, attended_count, minutes, status, created_by, created_at)
     VALUES (?, ?, 'committee', ?, ?, '2027-01-10', '18:30', '20:00', 'Clubhouse Hall', ?, 5, 0, '', 'scheduled', 'usr_secretary', ?)`
  ).run(
    meetingIdNext, assocId,
    'Monthly Committee Review & Lift AMC Decision',
    'மாதாந்திர குழு ஆய்வு & மின்தூக்கி AMC முடிவு',
    '1. Review Q3 income & expense statement\n2. Compare 3 Lift AMC renewal quotes\n3. Approve rooftop solar feasibility survey\n4. Review overdue complaints & water tanker spend',
    isoNow
  );

  const resDues = 'res_2025_01';
  const resLift = 'res_2025_02';
  const resThreshold = 'res_2025_03';
  db.prepare(
    `INSERT INTO resolutions (id, association_id, meeting_id, ref_no, title, title_ta, body, category, linked_record_type, linked_record_id, action_owner, due_date, status, decided_at, recorded_by)
     VALUES (?, ?, ?, 'RES-2025/01', ?, ?, ?, 'dues', 'dues_structure', 'ds_maint', 'Treasurer', '2025-04-01', 'completed', '2025-04-12', 'usr_secretary')`
  ).run(
    resDues, assocId, meetingIdPrev,
    'Maintenance rate structure FY 2025–27',
    'பராமரிப்புக் கட்டண அமைப்பு 2025–27',
    'Set monthly maintenance at ₹2,000 base + ₹1/sq.ft area charge, plus ₹400/flat monthly sinking fund contribution.',
  );
  db.prepare(
    `INSERT INTO resolutions (id, association_id, meeting_id, ref_no, title, title_ta, body, category, linked_record_type, linked_record_id, action_owner, due_date, status, decided_at, recorded_by)
     VALUES (?, ?, ?, 'RES-2025/02', ?, ?, ?, 'contract', 'contract', 'ctr_lift', 'Secretary', '2027-01-15', 'in_progress', '2025-04-12', 'usr_secretary')`
  ).run(
    resLift, assocId, meetingIdPrev,
    'Lift AMC renewal competitive quotes',
    'மின்தூக்கி AMC புதுப்பிப்பு மேற்கோள்கள்',
    'Collect minimum 3 vendor quotes before renewing annual lift maintenance contract.'
  );
  db.prepare(
    `INSERT INTO resolutions (id, association_id, meeting_id, ref_no, title, title_ta, body, category, linked_record_type, linked_record_id, action_owner, due_date, status, decided_at, recorded_by)
     VALUES (?, ?, ?, 'RES-2025/03', ?, ?, ?, 'governance', 'association', 'assoc_kaveri', 'Committee', '2025-04-15', 'completed', '2025-04-12', 'usr_secretary')`
  ).run(
    resThreshold, assocId, meetingIdPrev,
    'Dual approval threshold for expenses above ₹15,000',
    '₹15,000க்கு மேற்பட்ட செலவுகளுக்கு இரட்டை ஒப்புதல்',
    'Expenses above ₹15,000 require two office bearers to approve. Treasurer cannot approve their own payment.'
  );

  // Dues structures (rules are data!)
  db.prepare(
    `INSERT INTO dues_structures (id, association_id, name, name_ta, charge_type, calc_mode, rate_paise, area_rate_paise, fund, effective_from, resolution_id, bylaw_note, active, created_by, created_at)
     VALUES ('ds_maint', ?, 'Monthly Maintenance (Mixed)', 'மாதாந்திர பராமரிப்பு (கலப்பு)', 'maintenance', 'mixed', 200000, 100, 'general', '2025-04-01', ?, 'Starter bylaw template — verify with your association bylaws.', 1, 'usr_treasurer', ?)`
  ).run(assocId, resDues, isoNow);
  db.prepare(
    `INSERT INTO dues_structures (id, association_id, name, name_ta, charge_type, calc_mode, rate_paise, area_rate_paise, fund, effective_from, resolution_id, bylaw_note, active, created_by, created_at)
     VALUES ('ds_sink', ?, 'Sinking Fund Contribution', 'மூழ்கும் நிதி பங்களிப்பு', 'sinking_fund', 'flat', 40000, 0, 'sinking', '2025-04-01', ?, 'Reserve for major capital repairs.', 1, 'usr_treasurer', ?)`
  ).run(assocId, resDues, isoNow);
  db.prepare(
    `INSERT INTO dues_structures (id, association_id, name, name_ta, charge_type, calc_mode, rate_paise, area_rate_paise, fund, effective_from, resolution_id, bylaw_note, active, created_by, created_at)
     VALUES ('ds_park', ?, 'Extra Covered Parking', 'கூடுதல் வாகன நிறுத்தம்', 'parking', 'flat', 50000, 0, 'general', '2025-04-01', ?, 'Per extra bay assigned.', 1, 'usr_treasurer', ?)`
  ).run(assocId, resDues, isoNow);

  // Opening balances (prior year closed & locked!)
  appendLedgerEvent(db, {
    associationId: assocId, entryType: 'opening_balance', debitAccount: '1020', creditAccount: '3010',
    amountPaise: 48500000, fund: 'general', occurredAt: '2026-03-31', recordedBy: 'usr_treasurer',
    description: 'Opening operating bank balance (FY 2025-26 close)',
  });
  appendLedgerEvent(db, {
    associationId: assocId, entryType: 'opening_balance', debitAccount: '1010', creditAccount: '3010',
    amountPaise: 1250000, fund: 'general', occurredAt: '2026-03-31', recordedBy: 'usr_treasurer',
    description: 'Opening cash in hand (FY 2025-26 close)',
  });
  appendLedgerEvent(db, {
    associationId: assocId, entryType: 'opening_balance', debitAccount: '1030', creditAccount: '3020',
    amountPaise: 96000000, fund: 'sinking', occurredAt: '2026-03-31', recordedBy: 'usr_treasurer',
    description: 'Opening Sinking Fund FD & Bank balance',
  });
  appendLedgerEvent(db, {
    associationId: assocId, entryType: 'opening_balance', debitAccount: '1040', creditAccount: '3030',
    amountPaise: 145000000, fund: 'corpus', occurredAt: '2026-03-31', recordedBy: 'usr_treasurer',
    description: 'Opening Corpus Fund FD balance',
  });

  // Lock prior financial year (demonstrates treasurer handover & period lock!)
  db.prepare(
    `INSERT INTO period_locks (
      id, association_id, period_label, locked_from, locked_to, locked_by,
      outgoing_treasurer, incoming_treasurer, opening_bank_paise, closing_bank_paise, closing_cash_paise,
      handover_notes, checklist_json, locked_at
    ) VALUES (?, ?, 'FY 2025-26', '2025-04-01', '2026-03-31', 'usr_president', 'Srinivasan K', 'Meenakshi Sundaram', 36000000, 48500000, 1250000, ?, ?, ?)`
  ).run(
    generateId('lck'), assocId,
    'Handover completed after AGM. Bank passbook, cheque book leaves #402101–402150, FD receipts, and Tally backup verified.',
    JSON.stringify([
      { item: 'Bank balance reconciled with statement', done: true },
      { item: 'Physical cash verified & counted', done: true },
      { item: 'Cheque books & FD originals handed over', done: true },
      { item: 'Digital account credentials rotated', done: true },
      { item: 'Pending vendor bills listed', done: true },
    ]),
    '2026-04-05T10:30:00Z'
  );

  // Vendors
  const vendorDefs = [
    { id: 'vnd_sec', name: 'Cauvery Guard Services', cat: 'security', contact: 'Ramesh', phone: '9840111222', note: 'Reliable night shifts; punctual invoicing', rating: 4 },
    { id: 'vnd_lift', name: 'Kone Elevators Demo AMC', cat: 'lift', contact: 'Vignesh', phone: '9840222333', note: 'Slow response on weekends; review renewal quote', rating: 3 },
    { id: 'vnd_hk', name: 'GreenClean Facility Team', cat: 'housekeeping', contact: 'Selvi', phone: '9840333444', note: 'Good morning corridor sweeping', rating: 5 },
    { id: 'vnd_water', name: 'Metro Water Tankers', cat: 'water', contact: 'Murugesan', phone: '9840444555', note: '12,000L tankers; check meter reading on delivery', rating: 4 },
    { id: 'vnd_gen', name: 'PowerCare Diesel & DG', cat: 'generator', contact: 'Karthik', phone: '9840555666', note: 'Annual DG servicing completed on time', rating: 4 },
    { id: 'vnd_eb', name: 'TANGEDCO Common Meter', cat: 'power', contact: 'EB Office', phone: '1912', note: 'Bi-monthly common area electricity', rating: 4 },
    { id: 'vnd_plumb', name: 'Sri Murugan Plumbing Works', cat: 'repairs', contact: 'Balu', phone: '9840666777', note: 'Fast leak repairs', rating: 5 },
    { id: 'vnd_gard', name: 'Velachery Garden Care', cat: 'garden', contact: 'Mani', phone: '9840777888', note: 'Bi-weekly pruning', rating: 4 },
  ];
  for (const v of vendorDefs) {
    db.prepare(
      `INSERT INTO vendors (id, association_id, name, category, contact_name, phone, private_notes, private_rating, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(v.id, assocId, v.name, v.cat, v.contact, v.phone, v.note, v.rating, isoNow);
  }

  // Generate 9 months of FY 2026-27 dues & payments across all 62 flats (Apr 2026 -> Dec 2026)
  const months = [
    '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
  ];
  const modes = ['upi', 'neft', 'upi', 'cheque', 'upi', 'cash'] as const;

  for (let mIdx = 0; mIdx < months.length; mIdx++) {
    const period = months[mIdx];
    const billDate = `${period}-01`;

    for (let fIdx = 0; fIdx < allFlats.length; fIdx++) {
      const f = allFlats[fIdx];
      const maintPaise = 200000 + f.area * 100; // ₹3,080 (2BHK) or ₹3,380 (3BHK)
      const sinkPaise = 40000; // ₹400
      const totalDue = maintPaise + sinkPaise;

      appendLedgerEvent(db, {
        associationId: assocId, entryType: 'charge', debitAccount: '1100', creditAccount: '4010',
        amountPaise: maintPaise, fund: 'general', flatId: f.id, period, occurredAt: billDate,
        recordedBy: 'usr_treasurer', resolutionId: resDues,
        description: `Maintenance ${period} — Flat ${f.unit}`,
      });
      appendLedgerEvent(db, {
        associationId: assocId, entryType: 'charge', debitAccount: '1100', creditAccount: '4060',
        amountPaise: sinkPaise, fund: 'sinking', flatId: f.id, period, occurredAt: billDate,
        recordedBy: 'usr_treasurer', resolutionId: resDues,
        description: `Sinking Fund ${period} — Flat ${f.unit}`,
      });

      // Collection rate ~92% in earlier months, ~76% in current month (Dec 2026)
      const isPaid = mIdx < 7
        ? !((fIdx + mIdx) % 19 === 0)
        : mIdx === 7
          ? fIdx % 10 !== 0
          : fIdx % 4 !== 0;

      // Ensure B-204 (demo resident) has one clean current due in Dec so UPI QR & pay-info are rich
      const shouldPay = f.unit === 'B-204' && mIdx === 8 ? false : isPaid;

      if (shouldPay) {
        const payDay = String(Math.min(25, 3 + ((fIdx * 3 + mIdx) % 15))).padStart(2, '0');
        const paidDate = `${period}-${payDay}`;
        const mode = modes[(fIdx + mIdx) % modes.length];
        const debitAcc = mode === 'cash' ? '1010' : '1020';
        const ref = mode === 'upi' ? `UPI${period.replace('-', '')}${f.unit.replace('-', '')}${100 + fIdx}`
          : mode === 'neft' ? `NEFT${mIdx}${fIdx}884`
          : mode === 'cheque' ? `CHQ${40100 + fIdx + mIdx}` : 'CASH-OFFICE';
        const receiptNo = nextReceiptNumber(db, assocId);

        const ev = appendLedgerEvent(db, {
          associationId: assocId, entryType: 'payment', debitAccount: debitAcc, creditAccount: '1100',
          amountPaise: totalDue, fund: 'general', flatId: f.id, period, occurredAt: paidDate,
          recordedBy: 'usr_treasurer', referenceType: 'receipt',
          description: `Receipt ${receiptNo} (${mode.toUpperCase()}) — Flat ${f.unit}`,
        });

        db.prepare(
          `INSERT INTO receipts (id, association_id, receipt_no, flat_id, ledger_event_id, amount_paise, paid_date, mode, reference, cheque_status, notes, issued_by, issued_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Meenakshi Sundaram', ?)`
        ).run(
          generateId('rcp'), assocId, receiptNo, f.id, ev.id, totalDue, paidDate, mode, ref,
          mode === 'cheque' ? (mIdx === 8 && fIdx % 5 === 0 ? 'deposited' : 'cleared') : null,
          `Maintenance & sinking fund (${period})`, `${paidDate}T11:15:00Z`
        );
      }
    }

    // Monthly recurring expenses
    const monthlyExps = [
      { cat: 'security', vendor: 'vnd_sec', amt: 6800000, desc: `Security guards salary (${period})`, descTa: `பாதுகாப்புப் பணியாளர் ஊதியம் (${period})` },
      { cat: 'housekeeping', vendor: 'vnd_hk', amt: 3200000, desc: `Housekeeping team (${period})`, descTa: `தூய்மைப் பணி (${period})` },
      { cat: 'water', vendor: 'vnd_water', amt: 1850000 + (mIdx % 3) * 250000, desc: `Water tanker supply (${period})`, descTa: `குடிநீர் டேங்கர் (${period})` },
      { cat: 'power', vendor: 'vnd_eb', amt: 2100000 + (mIdx % 2) * 300000, desc: `Common area EB bill (${period})`, descTa: `பொதுப் பகுதி மின் கட்டணம் (${period})` },
      { cat: 'garden', vendor: 'vnd_gard', amt: 650000, desc: `Garden maintenance (${period})`, descTa: `தோட்டப் பராமரிப்பு (${period})` },
    ];
    if (mIdx % 2 === 1) {
      monthlyExps.push({ cat: 'generator', vendor: 'vnd_gen', amt: 980000, desc: `DG diesel & oil check (${period})`, descTa: `மின்னாக்கி டீசல் (${period})` });
    }
    if (mIdx === 3) {
      monthlyExps.push({ cat: 'insurance', vendor: 'vnd_sec', amt: 2450000, desc: 'Building fire & common area insurance', descTa: 'கட்டிடக் காப்பீடு' });
    }
    if (mIdx === 5) {
      monthlyExps.push({ cat: 'statutory', vendor: 'vnd_plumb', amt: 1200000, desc: 'Annual audit fee advance (FY 2025-26)', descTa: 'தணிக்கை கட்டண முன்பணம்' });
    }
    if (mIdx === 7) {
      monthlyExps.push({ cat: 'repairs', vendor: 'vnd_plumb', amt: 1420000, desc: 'Block B main sump valve replacement', descTa: 'தொகுதி B நீர் வால்வு மாற்று' });
    }

    for (const e of monthlyExps) {
      const expDate = `${period}-18`;
      const acc = EXPENSE_CATEGORY_TO_ACCOUNT[e.cat] || '5190';
      const ev = appendLedgerEvent(db, {
        associationId: assocId, entryType: 'expense', debitAccount: acc, creditAccount: '1020',
        amountPaise: e.amt, fund: 'general', period, occurredAt: expDate,
        recordedBy: 'usr_treasurer', approvedBy: 'usr_president',
        referenceType: 'expense', description: e.desc,
      });
      db.prepare(
        `INSERT INTO expenses (id, association_id, category, vendor_id, budget_line, amount_paise, expense_date, paid_mode, reference, description, description_ta, status, recorded_by, ledger_event_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'neft', ?, ?, ?, 'approved', 'usr_treasurer', ?, ?)`
      ).run(
        generateId('exp'), assocId, e.cat, e.vendor, e.cat, e.amt, expDate,
        `BILL-${period}-${e.cat.slice(0, 3).toUpperCase()}`, e.desc, e.descTa, ev.id, `${expDate}T16:00:00Z`
      );
    }
  }

  // Add one pending expense above ₹15,000 threshold awaiting 2nd office-bearer approval
  const pendingExpId = 'exp_pending_pump';
  const pendingReqId = 'apr_pending_pump';
  db.prepare(
    `INSERT INTO expenses (id, association_id, category, vendor_id, budget_line, amount_paise, expense_date, paid_mode, reference, description, description_ta, status, recorded_by, approval_request_id, created_at)
     VALUES (?, ?, 'repairs', 'vnd_plumb', 'repairs', 2850000, '2026-12-22', 'neft', 'QUO-PUMP-44', 'Booster pump rewinding & starter panel (Block C)', 'பூஸ்டர் பம்ப் பழுது (தொகுதி C)', 'pending_approval', 'usr_treasurer', ?, ?)`
  ).run(pendingExpId, assocId, pendingReqId, isoNow);
  db.prepare(
    `INSERT INTO approval_requests (id, association_id, kind, target_id, title, amount_paise, payload_json, required_approvals, requested_by, status, created_at)
     VALUES (?, ?, 'expense', ?, 'Approve ₹28,500 booster pump repair', 2850000, ?, 2, 'usr_treasurer', 'pending', ?)`
  ).run(pendingReqId, assocId, pendingExpId, JSON.stringify({ expenseId: pendingExpId }), isoNow);

  // Annual budgets (FY 2026-27)
  const budgetRows: Array<[string, number]> = [
    ['security', 84000000], ['housekeeping', 40000000], ['lift', 16000000],
    ['generator', 7500000], ['power', 28000000], ['water', 24000000],
    ['repairs', 18000000], ['garden', 8000000], ['insurance', 3000000],
    ['statutory', 2500000], ['events', 6000000], ['miscellaneous', 5000000],
  ];
  for (const [cat, amt] of budgetRows) {
    db.prepare(`INSERT INTO budgets (id, association_id, fy, category, annual_budget_paise) VALUES (?, ?, '2026-27', ?, ?)`).run(
      generateId('bgt'), assocId, cat, amt
    );
  }

  // Sample imported Bank Statement with unmatched credits for Treasurer Confirm flow
  const stmtId = 'stmt_demo_dec';
  db.prepare(
    `INSERT INTO bank_statements (id, association_id, file_name, imported_by, imported_at, closing_balance_paise, tx_count)
     VALUES (?, ?, 'IndianBank_Dec2026_Demo.csv', 'usr_treasurer', ?, 128450000, 4)`
  ).run(stmtId, assocId, isoNow);

  const sampleTx = [
    { date: '2026-12-23', desc: 'UPI/B-204/Arun Prakash/MAINT DEC', ref: 'UPI20261223B204', amt: 348000 },
    { date: '2026-12-24', desc: 'NEFT/Priya Venkatesh/C401 maintenance', ref: 'NEFT24DEC991', amt: 378000 },
    { date: '2026-12-24', desc: 'IMPS/Unknown sender/Flat maint', ref: 'IMPS881224', amt: 348000 },
    { date: '2026-12-25', desc: 'UPI/A-104/Dec dues', ref: 'UPI20261225A104', amt: 378000 },
  ];
  const flatCandidates = allFlats.map((f) => ({
    id: f.id, unitNumber: f.unit, residentName: f.tenant || f.owner, balancePaise: f.type === '3BHK' ? 378000 : 348000,
  }));
  for (const tx of sampleTx) {
    const best = suggestFlatMatchForCredit({ amountPaise: tx.amt, description: tx.desc, reference: tx.ref }, flatCandidates);
    db.prepare(
      `INSERT INTO bank_transactions (id, statement_id, association_id, tx_date, description, reference, amount_paise, direction, status, suggested_flat_id, match_score, match_reasons)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'credit', ?, ?, ?, ?)`
    ).run(
      generateId('btx'), stmtId, assocId, tx.date, tx.desc, tx.ref, tx.amt,
      best.flatId ? 'unmatched' : 'suspense', best.flatId, best.score, best.reasons.join('; ')
    );
  }

  // Notices (emergency, urgent, general + block-specific)
  const notices = [
    {
      id: 'ntc_water_cut',
      title: 'Scheduled Overhead Tank Cleaning & Water Cut (Sat 10 AM–3 PM)',
      titleTa: 'மேல்நிலைத் தொட்டி சுத்தம் & குடிநீர் நிறுத்தம் (சனி 10–3 மணி)',
      body: 'Block A & B overhead tanks will be scrubbed and chlorinated this Saturday between 10:00 AM and 3:00 PM. Please store sufficient water beforehand. For emergencies call Fire 101 / Ambulance 108 / EB 1912.',
      bodyTa: 'தொகுதி A மற்றும் B மேல்நிலைத் தொட்டிகள் இந்தச் சனிக்கிழமை காலை 10:00 முதல் பிற்பகல் 3:00 மணி வரை சுத்தம் செய்யப்படும். போதுமான தண்ணீரை முன்கூட்டியே சேமித்து வைக்கவும். அவசர உதவிக்கு: தீயணைப்பு 101 / ஆம்புலன்ஸ் 108 / மின்சாரம் 1912.',
      audience: 'all', priority: 'emergency',
      emergency: JSON.stringify([
        { label: 'Fire & Rescue', number: '101', verified: 'Official TN helpline · 2026-12' },
        { label: 'Ambulance / Emergency', number: '108', verified: 'Official National helpline · 2026-12' },
        { label: 'Electricity Fault (TANGEDCO)', number: '1912', verified: 'Official TN helpline · 2026-12' },
        { label: 'Police', number: '100 / 112', verified: 'Official helpline · 2026-12' },
      ]),
    },
    {
      id: 'ntc_agm',
      title: 'Committee Meeting & Lift AMC Quote Review — 10 Jan',
      titleTa: 'குழு கூட்டம் & மின்தூக்கி AMC ஆய்வு — ஜனவரி 10',
      body: 'Residents are welcome to share feedback on lift maintenance before the committee meeting on 10 January at 6:30 PM in the Clubhouse Hall.',
      bodyTa: 'ஜனவரி 10 மாலை 6:30 மணிக்கு கிளப்ஹவுஸ் அரங்கத்தில் நடைபெறும் கூட்டத்திற்கு முன் மின்தூக்கிப் பராமரிப்பு குறித்த கருத்துகளைப் பகிரலாம்.',
      audience: 'all', priority: 'normal', emergency: null,
    },
    {
      id: 'ntc_parking',
      title: 'Gentle Reminder: Guest Parking Stickers',
      titleTa: 'நினைவூட்டல்: விருந்தினர் வாகன நிறுத்தம்',
      body: 'Please ask visitors to park only in marked guest slots near Gate 2 so emergency access lanes stay clear.',
      bodyTa: 'அவசர வழித் தடையின்றி இருக்க விருந்தினர்கள் வாயில் 2 அருகே குறிக்கப்பட்ட இடங்களில் மட்டுமே நிறுத்துமாறு கேட்டுக்கொள்கிறோம்.',
      audience: 'all', priority: 'normal', emergency: null,
    },
  ];
  for (const n of notices) {
    db.prepare(
      `INSERT INTO notices (id, association_id, title, title_ta, body, body_ta, audience, priority, emergency_contacts_json, published_by, archived, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'usr_secretary', 0, ?)`
    ).run(n.id, assocId, n.title, n.titleTa, n.body, n.bodyTa, n.audience, n.priority, n.emergency, isoNow);
  }
  // Seed sample acknowledgements (~60% of flats)
  for (let i = 0; i < 38; i++) {
    db.prepare(`INSERT INTO notice_acks (notice_id, flat_id, user_id, ack_at) VALUES ('ntc_water_cut', ?, 'usr_resident', ?)`).run(
      allFlats[i].id, isoNow
    );
  }

  // Advisory poll
  db.prepare(
    `INSERT INTO polls (id, association_id, question, question_ta, options_json, anonymous, one_per_flat, expires_at, created_by, created_at)
     VALUES ('poll_ev', ?, 'Preferred slot for shared EV charging bay survey? (Advisory only)', 'பகிரப்பட்ட EV சார்ஜிங் இடத்திற்கான விருப்பம்? (ஆலோசனை மட்டும்)', ?, 1, 1, '2027-01-31', 'usr_secretary', ?)`
  ).run(assocId, JSON.stringify(['Basement near Gate 1', 'Visitor lot corner', 'Not needed now']), isoNow);
  for (let i = 0; i < 24; i++) {
    db.prepare(`INSERT INTO poll_votes (id, poll_id, flat_key, option_index, voted_at) VALUES (?, 'poll_ev', ?, ?, ?)`).run(
      generateId('pv'), allFlats[i].id, i % 3 === 0 ? 1 : i % 5 === 0 ? 2 : 0, isoNow
    );
  }

  // Complaints (including overdue, duplicate with me-too, resolved, closed, and private neighbour complaint)
  const c1 = 'cmp_lift_b';
  const c2 = 'cmp_leak_c';
  const c3 = 'cmp_priv_noise';
  const c4 = 'cmp_light_a';
  const twoDaysAgo = new Date(now.getTime() - 48 * 3600 * 1000).toISOString();
  const fiveDaysAgo = new Date(now.getTime() - 5 * 24 * 3600 * 1000).toISOString();
  const oneDayAgo = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();

  db.prepare(
    `INSERT INTO complaints (id, association_id, category, flat_id, location, title, description, urgency, is_private, is_anonymous, status, assigned_to, vendor_id, me_too_count, sla_due_at, created_by, created_at, updated_at)
     VALUES (?, ?, 'lift', ?, 'Block B Lift', 'Block B lift door jerks on Floor 3', 'Door closes abruptly on Floor 3; happened twice this week.', 'high', 0, 0, 'in_progress', 'Kone Elevators Demo AMC', 'vnd_lift', 4, ?, 'usr_resident', ?, ?)`
  ).run(c1, assocId, flatIdsByUnit['B-204'], oneDayAgo, twoDaysAgo, isoNow);
  db.prepare(`INSERT INTO complaint_events (id, complaint_id, status, actor_id, actor_name, note, created_at) VALUES (?, ?, 'open', 'usr_resident', 'Arun Prakash', 'Complaint logged', ?)`).run(generateId('cev'), c1, twoDaysAgo);
  db.prepare(`INSERT INTO complaint_events (id, complaint_id, status, actor_id, actor_name, note, created_at) VALUES (?, ?, 'in_progress', 'usr_secretary', 'Kavitha Natarajan', 'Vendor technician notified — parts inspection scheduled', ?)`).run(generateId('cev'), c1, oneDayAgo);

  db.prepare(
    `INSERT INTO complaints (id, association_id, category, flat_id, location, title, description, urgency, is_private, is_anonymous, status, me_too_count, sla_due_at, created_by, created_at, updated_at)
     VALUES (?, ?, 'leaks', ?, 'Block C Stairwell Floor 2', 'Seepage near Block C 2nd floor pipeline', 'Slow dripping near fire riser duct.', 'normal', 0, 0, 'open', 2, ?, 'usr_tenant', ?, ?)`
  ).run(c2, assocId, flatIdsByUnit['C-401'], new Date(now.getTime() + 48 * 3600 * 1000).toISOString(), isoNow, isoNow);

  db.prepare(
    `INSERT INTO complaints (id, association_id, category, flat_id, location, title, description, urgency, is_private, is_anonymous, status, mediation_note, sla_due_at, created_by, created_at, updated_at)
     VALUES (?, ?, 'noise', ?, 'Private matter', 'Late-night music after quiet hours (private)', 'Kindly speak gently with the neighbouring household about quiet hours after 10 PM.', 'normal', 1, 0, 'acknowledged', 'President spoke neutrally with both parties; reminder about quiet hours accepted.', ?, 'usr_resident', ?, ?)`
  ).run(c3, assocId, flatIdsByUnit['B-204'], new Date(now.getTime() + 72 * 3600 * 1000).toISOString(), oneDayAgo, isoNow);

  db.prepare(
    `INSERT INTO complaints (id, association_id, category, flat_id, location, title, description, urgency, is_private, is_anonymous, status, assigned_to, work_order_cost_paise, proof_note, resolved_at, closed_at, sla_due_at, created_by, created_at, updated_at)
     VALUES (?, ?, 'power', ?, 'Block A Lobby', 'Lobby LED tube flickering', 'Replaced 20W LED batten near mailbox.', 'low', 0, 0, 'closed', 'Murugan S', 45000, 'Tested new Philips 20W batten.', ?, ?, ?, 'usr_resident', ?, ?)`
  ).run(c4, assocId, flatIdsByUnit['A-101'], oneDayAgo, isoNow, twoDaysAgo, fiveDaysAgo, isoNow);

  // Contracts (Lift AMC nearing renewal in 18 days!)
  const liftEnd = new Date(now.getTime() + 18 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  db.prepare(
    `INSERT INTO contracts (id, association_id, vendor_id, service_type, title, start_date, end_date, cost_paise, payment_schedule, scope, visits_promised, visits_delivered, renewal_lead_days, proof_notes, status, resolution_id)
     VALUES ('ctr_lift', ?, 'vnd_lift', 'lift', 'Annual Lift AMC (3 Passenger Lifts)', '2026-01-14', ?, 14800000, 'Quarterly', 'Monthly preventive service + breakdown cover', 12, 10, 30, '2 pending weekend log slips requested', 'active', ?)`
  ).run(assocId, liftEnd, resLift);
  db.prepare(
    `INSERT INTO contracts (id, association_id, vendor_id, service_type, title, start_date, end_date, cost_paise, payment_schedule, scope, visits_promised, visits_delivered, renewal_lead_days, status)
     VALUES ('ctr_sec', ?, 'vnd_sec', 'security', '24x7 Security Guard Contract (3 shifts)', '2026-04-01', '2027-03-31', 81600000, 'Monthly', 'Gate 1 & 2, night rounds, visitor register', 12, 9, 45, 'active')`
  ).run(assocId);
  db.prepare(
    `INSERT INTO contracts (id, association_id, vendor_id, service_type, title, start_date, end_date, cost_paise, payment_schedule, scope, visits_promised, visits_delivered, renewal_lead_days, status)
     VALUES ('ctr_gen', ?, 'vnd_gen', 'generator', '62.5 kVA DG Set AMC', '2026-04-01', '2027-03-31', 4200000, 'Half-yearly', 'Quarterly oil & filter check, load bank test', 4, 3, 30, 'active')`
  ).run(assocId);

  // Quotes comparison for Lift AMC renewal
  const quotes = [
    ['Kone Elevators Demo AMC', 15200000, '12 months comprehensive', '4 hr SLA'],
    ['Apex Vertical Care (Demo)', 13600000, '12 months semi-comprehensive', '6 hr SLA'],
    ['Southern Lift Engineers (Demo)', 14100000, '12 months comprehensive', '3 hr SLA'],
  ];
  for (const [vn, amt, w, tl] of quotes) {
    db.prepare(
      `INSERT INTO quotes (id, association_id, job_title, vendor_name, amount_paise, warranty_note, timeline_note, selected, resolution_id, created_at)
       VALUES (?, ?, 'Lift AMC Renewal 2027–28', ?, ?, ?, ?, 0, ?, ?)`
    ).run(generateId('quo'), assocId, vn, amt, w, tl, resLift, isoNow);
  }

  // Asset Register (QR labels supported)
  const assets = [
    ['AST-LIFT-A', 'Block A Passenger Lift', 'தொகுதி A மின்தூக்கி', 'lift', 'Block A', '2021-02-10', '2024-02-10', 'ctr_lift', '2026-12-02', '2027-01-02'],
    ['AST-LIFT-B', 'Block B Passenger Lift', 'தொகுதி B மின்தூக்கி', 'lift', 'Block B', '2021-02-10', '2024-02-10', 'ctr_lift', '2026-12-04', '2027-01-04'],
    ['AST-DG-01', '62.5 kVA Backup Generator', '62.5 kVA மின்னாக்கி', 'generator', 'Utility Room', '2021-03-15', '2023-03-15', 'ctr_gen', '2026-11-15', '2027-02-15'],
    ['AST-STP-01', 'Sewage Treatment Plant (STP)', 'கழிவுநீர் சுத்திகரிப்பு ஆலை', 'stp', 'Basement East', '2021-01-20', '2023-01-20', null, '2026-12-01', '2027-01-01'],
    ['AST-FIRE-01', 'Fire Hydrant & Extinguishers', 'தீயணைப்பு சாதனங்கள்', 'fire', 'All Floors', '2021-04-01', '2022-04-01', null, '2026-08-10', '2027-02-10'],
  ];
  for (const a of assets) {
    db.prepare(
      `INSERT INTO assets (id, association_id, asset_code, name, name_ta, category, location, purchase_date, warranty_until, amc_contract_id, last_service_date, next_service_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(generateId('ast'), assocId, ...a);
  }

  // Bylaws & FAQ library
  const bylaws = [
    ['1.1', 'Maintenance Due Date', 'பராமரிப்புக் கட்டணக் கடைசித் தேதி', 'Maintenance dues are payable on or before the 10th of each month. Starter template — confirm with your registered bylaws.', 'ஒவ்வொரு மாதமும் 10-ஆம் தேதிக்குள் பராமரிப்புக் கட்டணம் செலுத்தப்பட வேண்டும். தொடக்க மாதிரி — உங்கள் துணைவிதிகளைச் சரிபார்க்கவும்.', 'When is monthly maintenance due?', 'On or before the 10th of each month (per starter template).'],
    ['2.4', 'Quiet Hours', 'அமைதி நேரம்', 'Please keep noise minimal between 10:00 PM and 6:00 AM. Repairs involving drilling are permitted 9:00 AM–6:00 PM except Sundays.', 'இரவு 10:00 மணி முதல் காலை 6:00 மணி வரை அதிக சத்தம் தவிர்க்கவும்.', 'What are the quiet hours?', '10:00 PM to 6:00 AM daily.'],
    ['3.2', 'Voting & Owner Rights', 'வாக்குரிமை & உரிமையாளர் உரிமைகள்', 'Notices, complaints, and common facilities apply equally to owners and tenants. Statutory voting, levies, and bylaws amendments follow the owner rights defined by the association’s bylaws.', 'அறிவிப்புகள், புகார்கள், வசதிகள் அனைவருக்கும் சமம். சட்ட வாக்கெடுப்பு துணைவிதிகளின்படி உரிமையாளர்களுக்கு மட்டுமே.', 'Can tenants raise complaints and book the clubhouse?', 'Yes! Tenants have equal access to notices, complaints, and facilities.'],
  ];
  for (const b of bylaws) {
    db.prepare(
      `INSERT INTO bylaws (id, association_id, section, title, title_ta, body, body_ta, faq_question, faq_answer, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(generateId('byl'), assocId, ...b, isoNow);
  }

  // Compliance reminders (Reminders only — no filing!)
  const compliance = [
    ['Lift Annual Inspection Certificate', 'மின்தூக்கி ஆண்டு ஆய்வுச் சான்றிதழ்', 'safety', liftEnd, 30, 'Check Tamil Nadu Lifts & Escalators Act renewal requirements with licensed inspector.'],
    ['Fire Safety NOC Renewal', 'தீயணைப்பு தடையின்மைச் சான்றிதழ்', 'safety', '2027-02-28', 45, 'Verify current Fire & Rescue renewal schedule.'],
    ['Annual Audit & AGM Filing Check', 'ஆண்டு தணிக்கை & AGM தாக்கல்', 'audit', '2027-09-30', 60, 'Confirm deadlines and formats with your Chartered Accountant.'],
    ['GST / TDS Applicability Review', 'GST / TDS பொருத்தம் ஆய்வு', 'tax', '2027-04-15', 30, 'Reminder only — verify current thresholds & exemptions with a qualified professional.'],
    ['Building Insurance Renewal', 'கட்டிடக் காப்பீடு புதுப்பிப்பு', 'insurance', '2027-07-15', 30, 'Review replacement cost coverage before renewal.'],
  ];
  for (const c of compliance) {
    db.prepare(
      `INSERT INTO compliance_items (id, association_id, title, title_ta, category, due_date, reminder_lead_days, status, notes, last_checked_source, verified_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'upcoming', ?, 'Association entered reminder — verify current law', '2026-12-01')`
    ).run(generateId('cmp'), assocId, ...c);
  }

  // Reusable Reminders table
  db.prepare(
    `INSERT INTO reminders (id, association_id, title, title_ta, category, due_date, lead_days, recurrence, max_sends_per_cycle, status)
     VALUES (?, ?, 'Lift AMC Renewal Review', 'மின்தூக்கி AMC புதுப்பிப்பு ஆய்வு', 'contract', ?, 30, 'yearly', 2, 'active')`
  ).run(generateId('rem'), assocId, liftEnd);
  db.prepare(
    `INSERT INTO reminders (id, association_id, title, title_ta, category, due_date, lead_days, recurrence, max_sends_per_cycle, status)
     VALUES (?, ?, 'Monthly Dues Polite Reminder (unpaid flats only)', 'மாதாந்திர கட்டண நினைவூட்டல்', 'dues', '2027-01-10', 3, 'monthly', 2, 'active')`
  ).run(generateId('rem'), assocId);

  // Facilities & booking
  db.prepare(
    `INSERT INTO facilities (id, association_id, name, name_ta, slot_minutes, deposit_paise, charge_paise, rules, rules_ta, active)
     VALUES ('fac_hall', ?, 'Clubhouse Party Hall', 'கிளப்ஹவுஸ் விருந்து அரங்கம்', 240, 200000, 150000, 'Max 60 guests. No loud music past 10 PM. Deposit recorded locally.', 'அதிகபட்சம் 60 பேர். இரவு 10 மணிக்குப் பிறகு இசை வேண்டாம்.', 1)`
  ).run(assocId);
  db.prepare(
    `INSERT INTO facilities (id, association_id, name, name_ta, slot_minutes, deposit_paise, charge_paise, rules, rules_ta, active)
     VALUES ('fac_guest', ?, 'Guest Room (Block A Terrace)', 'விருந்தினர் அறை', 1440, 100000, 80000, 'Valid for family visitors of residents. Max 3 nights.', 'குடியிருப்பாளர் விருந்தினர்களுக்கு மட்டுமே.', 1)`
  ).run(assocId);
  db.prepare(
    `INSERT INTO facilities (id, association_id, name, name_ta, slot_minutes, deposit_paise, charge_paise, rules, rules_ta, active)
     VALUES ('fac_court', ?, 'Badminton Court', 'பேட்மிண்டன் மைதானம்', 60, 0, 0, 'Non-marking shoes required. One slot per flat per day.', 'நாளைக்கு ஒரு வீட்டிற்கு ஒரு நேரம்.', 1)`
  ).run(assocId);

  const nextWeek = new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  db.prepare(
    `INSERT INTO facility_bookings (id, facility_id, association_id, flat_id, booked_by, booking_date, start_time, end_time, purpose, deposit_paise, charge_paise, status, created_at)
     VALUES (?, 'fac_hall', ?, ?, 'usr_resident', ?, '17:00', '21:00', 'Family birthday gathering', 200000, 150000, 'confirmed', ?)`
  ).run(generateId('fbk'), assocId, flatIdsByUnit['B-204'], nextWeek, isoNow);

  // Move-in slot & minimal domestic help / visitor entries
  db.prepare(
    `INSERT INTO move_slots (id, association_id, flat_id, move_type, slot_date, time_slot, lift_reserved, deposit_paise, sticker_no, checklist_notes, status, created_by, created_at)
     VALUES (?, ?, ?, 'move_in', ?, '09:00–13:00', 1, 500000, 'STK-C401-NEW', 'Use service padding inside Block C lift.', 'scheduled', 'usr_secretary', ?)`
  ).run(generateId('mov'), assocId, flatIdsByUnit['C-401'], nextWeek, isoNow);
  db.prepare(
    `INSERT INTO domestic_help (id, association_id, name, role, flat_ids_csv, valid_from, active)
     VALUES (?, ?, 'Lakshmi D', 'Househelp', 'A-101,A-204,B-204', '2025-06-01', 1)`
  ).run(generateId('hlp'), assocId);
  db.prepare(
    `INSERT INTO visitors (id, association_id, flat_id, name, kind, expected_time, gate_status, retention_until, logged_by, created_at)
     VALUES (?, ?, ?, 'Book Courier Delivery', 'delivery', ?, 'pre_approved', ?, 'usr_resident', ?)`
  ).run(
    generateId('vis'), assocId, flatIdsByUnit['B-204'],
    new Date(now.getTime() + 4 * 3600 * 1000).toISOString(),
    new Date(now.getTime() + 14 * 24 * 3600 * 1000).toISOString().slice(0, 10),
    isoNow
  );

  // Community sharing board (reusing neighbourhood sharing circle!)
  db.prepare(
    `INSERT INTO community_posts (id, association_id, kind, title, body, flat_label, author_id, status, created_at)
     VALUES (?, ?, 'tools_skills', 'Folding ladder & Bosch drill available to borrow', 'Happy to lend for weekend shelf fixes — message via office desk or intercom.', 'B-204', 'usr_resident', 'active', ?)`
  ).run(generateId('cp'), assocId, isoNow);
  db.prepare(
    `INSERT INTO community_posts (id, association_id, kind, title, body, flat_label, author_id, status, created_at)
     VALUES (?, ?, 'lost_found', 'Found: Silver spectacle case near Clubhouse', 'Kept safely with security at Gate 1.', 'Gate 1', 'usr_staff', 'active', ?)`
  ).run(generateId('cp'), assocId, isoNow);
  db.prepare(
    `INSERT INTO community_posts (id, association_id, kind, title, body, flat_label, author_id, status, created_at)
     VALUES (?, ?, 'event', 'Pongal Kolam Morning — 14 Jan', 'Join neighbours in the courtyard at 7 AM. Tea & sundal arranged by volunteers.', 'Common Courtyard', 'usr_secretary', 'active', ?)`
  ).run(generateId('cp'), assocId, isoNow);

  appendAuditLog(db, {
    associationId: assocId,
    action: 'seed.initialized',
    actorId: 'system',
    actorRole: 'system',
    entityType: 'association',
    entityId: assocId,
    summary: 'Initialized demo data for 62-flat fictional association (Kaveri Garden Apartments).',
  });

  return true;
}
