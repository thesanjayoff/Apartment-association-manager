import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const BACKUP_DIR = path.join(DATA_DIR, 'backups');

export function ensureDataDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

export function openDatabase(dbPath?: string): DatabaseSync {
  const target = dbPath || path.join(DATA_DIR, 'kuzhu-kanakku.sqlite');
  if (target !== ':memory:') {
    fs.mkdirSync(path.dirname(target), { recursive: true });
  }
  const db = new DatabaseSync(target);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  initSchema(db);
  return db;
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS associations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_ta TEXT,
      address TEXT,
      registration_no TEXT,
      registration_act TEXT,
      bank_name TEXT,
      bank_account_holder TEXT,
      bank_account_number_masked TEXT,
      bank_ifsc TEXT,
      upi_id TEXT,
      financial_year_start_month INTEGER NOT NULL DEFAULT 4,
      expense_approval_threshold_paise INTEGER NOT NULL DEFAULT 1500000,
      required_approvals_above_threshold INTEGER NOT NULL DEFAULT 2,
      quiet_hours_start INTEGER NOT NULL DEFAULT 21,
      quiet_hours_end INTEGER NOT NULL DEFAULT 8,
      reminder_max_per_cycle INTEGER NOT NULL DEFAULT 2,
      sla_hours_json TEXT NOT NULL DEFAULT '{"urgent":6,"high":24,"normal":72,"low":120}',
      privacy_notice_en TEXT,
      privacy_notice_ta TEXT,
      starter_template_note TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE,
      phone TEXT,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      preferred_lang TEXT NOT NULL DEFAULT 'en',
      mfa_enabled INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      association_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS otp_codes (
      id TEXT PRIMARY KEY,
      contact TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS circles (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      name_ta TEXT,
      kind TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'public_to_members',
      UNIQUE(association_id, slug)
    );

    CREATE TABLE IF NOT EXISTS blocks (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      name TEXT NOT NULL,
      floors INTEGER NOT NULL DEFAULT 4,
      UNIQUE(association_id, name)
    );

    CREATE TABLE IF NOT EXISTS flats (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      block_id TEXT,
      unit_number TEXT NOT NULL,
      floor INTEGER NOT NULL DEFAULT 1,
      area_sqft INTEGER NOT NULL DEFAULT 1000,
      flat_type TEXT NOT NULL DEFAULT '2BHK',
      parking_slots TEXT,
      occupancy_status TEXT NOT NULL DEFAULT 'owner_occupied',
      owner_name TEXT,
      owner_phone TEXT,
      owner_email TEXT,
      tenant_name TEXT,
      tenant_phone TEXT,
      resident_count INTEGER NOT NULL DEFAULT 2,
      vehicle_numbers TEXT,
      emergency_contact_name TEXT,
      emergency_contact_phone TEXT,
      move_in_date TEXT,
      move_out_date TEXT,
      consent_show_phone INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(association_id, unit_number)
    );

    CREATE TABLE IF NOT EXISTS flat_occupancies (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      flat_id TEXT NOT NULL,
      occupancy_type TEXT NOT NULL,
      occupant_name TEXT NOT NULL,
      move_in_date TEXT NOT NULL,
      move_out_date TEXT,
      deposit_paise INTEGER NOT NULL DEFAULT 0,
      vehicle_sticker TEXT,
      handover_notes TEXT,
      recorded_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS memberships (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      association_id TEXT NOT NULL,
      flat_id TEXT,
      role TEXT NOT NULL,
      occupancy_type TEXT NOT NULL DEFAULT 'owner',
      term_start TEXT,
      term_end TEXT,
      verified INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, association_id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (association_id) REFERENCES associations(id)
    );

    CREATE TABLE IF NOT EXISTS invite_codes (
      code TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      flat_id TEXT,
      role TEXT NOT NULL DEFAULT 'resident',
      occupancy_type TEXT NOT NULL DEFAULT 'owner',
      expires_at TEXT NOT NULL,
      max_uses INTEGER NOT NULL DEFAULT 1,
      uses INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dues_structures (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      name TEXT NOT NULL,
      name_ta TEXT,
      charge_type TEXT NOT NULL,
      calc_mode TEXT NOT NULL,
      rate_paise INTEGER NOT NULL DEFAULT 0,
      area_rate_paise INTEGER NOT NULL DEFAULT 0,
      fund TEXT NOT NULL DEFAULT 'general',
      effective_from TEXT NOT NULL,
      effective_to TEXT,
      resolution_id TEXT,
      bylaw_note TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- APPEND-ONLY IMMUTABLE LEDGER
    CREATE TABLE IF NOT EXISTS ledger_events (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      entry_type TEXT NOT NULL,
      debit_account TEXT NOT NULL,
      credit_account TEXT NOT NULL,
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      fund TEXT NOT NULL DEFAULT 'general',
      flat_id TEXT,
      period TEXT,
      occurred_at TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      recorded_by TEXT NOT NULL,
      approved_by TEXT,
      reference_type TEXT,
      reference_id TEXT,
      reverses_event_id TEXT,
      resolution_id TEXT,
      description TEXT NOT NULL,
      reason TEXT,
      prev_hash TEXT NOT NULL,
      hash TEXT NOT NULL,
      UNIQUE(association_id, seq)
    );

    CREATE TRIGGER IF NOT EXISTS trg_ledger_no_update
    BEFORE UPDATE ON ledger_events
    BEGIN
      SELECT RAISE(ABORT, 'ledger_events is append-only; use a reversing entry');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_ledger_no_delete
    BEFORE DELETE ON ledger_events
    BEGIN
      SELECT RAISE(ABORT, 'ledger_events is append-only; deletion forbidden');
    END;

    CREATE TABLE IF NOT EXISTS receipts (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      receipt_no TEXT NOT NULL,
      flat_id TEXT NOT NULL,
      ledger_event_id TEXT NOT NULL,
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      paid_date TEXT NOT NULL,
      mode TEXT NOT NULL,
      reference TEXT,
      bank_name TEXT,
      cheque_status TEXT,
      notes TEXT,
      issued_by TEXT NOT NULL,
      issued_at TEXT NOT NULL,
      reversed_by_event_id TEXT,
      UNIQUE(association_id, receipt_no)
    );

    CREATE TABLE IF NOT EXISTS approval_requests (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      target_id TEXT,
      title TEXT NOT NULL,
      amount_paise INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL,
      required_approvals INTEGER NOT NULL DEFAULT 1,
      requested_by TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS approval_votes (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      decision TEXT NOT NULL,
      note TEXT,
      decided_at TEXT NOT NULL,
      UNIQUE(request_id, actor_id)
    );

    CREATE TABLE IF NOT EXISTS uploads (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      purpose TEXT NOT NULL,
      uploaded_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vendors (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      contact_name TEXT,
      phone TEXT,
      email TEXT,
      tax_note TEXT,
      private_notes TEXT,
      private_rating INTEGER,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      category TEXT NOT NULL,
      vendor_id TEXT,
      budget_line TEXT,
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      expense_date TEXT NOT NULL,
      paid_mode TEXT NOT NULL,
      reference TEXT,
      bill_file_id TEXT,
      description TEXT NOT NULL,
      description_ta TEXT,
      status TEXT NOT NULL DEFAULT 'recorded',
      recorded_by TEXT NOT NULL,
      ledger_event_id TEXT,
      approval_request_id TEXT,
      resolution_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS budgets (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      fy TEXT NOT NULL,
      category TEXT NOT NULL,
      annual_budget_paise INTEGER NOT NULL DEFAULT 0,
      UNIQUE(association_id, fy, category)
    );

    CREATE TABLE IF NOT EXISTS bank_statements (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      imported_by TEXT NOT NULL,
      imported_at TEXT NOT NULL,
      closing_balance_paise INTEGER,
      tx_count INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS bank_transactions (
      id TEXT PRIMARY KEY,
      statement_id TEXT NOT NULL,
      association_id TEXT NOT NULL,
      tx_date TEXT NOT NULL,
      description TEXT NOT NULL,
      reference TEXT,
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      direction TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'unmatched',
      suggested_flat_id TEXT,
      match_score INTEGER NOT NULL DEFAULT 0,
      match_reasons TEXT,
      confirmed_flat_id TEXT,
      receipt_id TEXT,
      confirmed_by TEXT,
      confirmed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS notices (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      title TEXT NOT NULL,
      title_ta TEXT,
      body TEXT NOT NULL,
      body_ta TEXT,
      audience TEXT NOT NULL DEFAULT 'all',
      block_id TEXT,
      priority TEXT NOT NULL DEFAULT 'normal',
      attachment_id TEXT,
      scheduled_for TEXT,
      expires_at TEXT,
      emergency_contacts_json TEXT,
      published_by TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notice_acks (
      notice_id TEXT NOT NULL,
      flat_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      ack_at TEXT NOT NULL,
      PRIMARY KEY (notice_id, flat_id)
    );

    CREATE TABLE IF NOT EXISTS polls (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      question TEXT NOT NULL,
      question_ta TEXT,
      options_json TEXT NOT NULL,
      anonymous INTEGER NOT NULL DEFAULT 1,
      one_per_flat INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS poll_votes (
      id TEXT PRIMARY KEY,
      poll_id TEXT NOT NULL,
      flat_key TEXT NOT NULL,
      option_index INTEGER NOT NULL,
      voted_at TEXT NOT NULL,
      UNIQUE(poll_id, flat_key)
    );

    CREATE TABLE IF NOT EXISTS complaints (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      category TEXT NOT NULL,
      flat_id TEXT,
      location TEXT,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      voice_transcript TEXT,
      urgency TEXT NOT NULL DEFAULT 'normal',
      is_private INTEGER NOT NULL DEFAULT 0,
      is_anonymous INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open',
      assigned_to TEXT,
      vendor_id TEXT,
      parent_complaint_id TEXT,
      me_too_count INTEGER NOT NULL DEFAULT 0,
      work_order_cost_paise INTEGER,
      bill_file_id TEXT,
      proof_note TEXT,
      mediation_note TEXT,
      agreed_outcome TEXT,
      sla_due_at TEXT,
      resolved_at TEXT,
      closed_at TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS complaint_events (
      id TEXT PRIMARY KEY,
      complaint_id TEXT NOT NULL,
      status TEXT NOT NULL,
      actor_id TEXT,
      actor_name TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS complaint_me_too (
      complaint_id TEXT NOT NULL,
      flat_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (complaint_id, flat_id)
    );

    CREATE TABLE IF NOT EXISTS contracts (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      vendor_id TEXT,
      service_type TEXT NOT NULL,
      title TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      cost_paise INTEGER NOT NULL DEFAULT 0,
      payment_schedule TEXT,
      scope TEXT,
      visits_promised INTEGER NOT NULL DEFAULT 12,
      visits_delivered INTEGER NOT NULL DEFAULT 0,
      renewal_lead_days INTEGER NOT NULL DEFAULT 30,
      proof_notes TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      resolution_id TEXT
    );

    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      asset_code TEXT NOT NULL,
      name TEXT NOT NULL,
      name_ta TEXT,
      category TEXT NOT NULL,
      location TEXT,
      purchase_date TEXT,
      warranty_until TEXT,
      amc_contract_id TEXT,
      last_service_date TEXT,
      next_service_date TEXT,
      service_notes TEXT,
      UNIQUE(association_id, asset_code)
    );

    CREATE TABLE IF NOT EXISTS maintenance_logs (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL,
      done_date TEXT NOT NULL,
      done_by TEXT NOT NULL,
      cost_paise INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quotes (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      job_title TEXT NOT NULL,
      vendor_name TEXT NOT NULL,
      amount_paise INTEGER NOT NULL,
      warranty_note TEXT,
      timeline_note TEXT,
      selected INTEGER NOT NULL DEFAULT 0,
      resolution_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meetings (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      title_ta TEXT,
      meeting_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      location TEXT,
      agenda TEXT,
      quorum_required INTEGER NOT NULL DEFAULT 15,
      attended_count INTEGER NOT NULL DEFAULT 0,
      minutes TEXT,
      status TEXT NOT NULL DEFAULT 'scheduled',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS resolutions (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      meeting_id TEXT,
      ref_no TEXT NOT NULL,
      title TEXT NOT NULL,
      title_ta TEXT,
      body TEXT NOT NULL,
      category TEXT NOT NULL,
      linked_record_type TEXT,
      linked_record_id TEXT,
      action_owner TEXT,
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      decided_at TEXT NOT NULL,
      recorded_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bylaws (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      section TEXT NOT NULL,
      title TEXT NOT NULL,
      title_ta TEXT,
      body TEXT NOT NULL,
      body_ta TEXT,
      faq_question TEXT,
      faq_answer TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS compliance_items (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      title TEXT NOT NULL,
      title_ta TEXT,
      category TEXT NOT NULL,
      due_date TEXT NOT NULL,
      reminder_lead_days INTEGER NOT NULL DEFAULT 30,
      document_file_id TEXT,
      status TEXT NOT NULL DEFAULT 'upcoming',
      notes TEXT,
      last_checked_source TEXT,
      verified_date TEXT
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      title TEXT NOT NULL,
      title_ta TEXT,
      category TEXT NOT NULL,
      due_date TEXT NOT NULL,
      lead_days INTEGER NOT NULL DEFAULT 7,
      recurrence TEXT NOT NULL DEFAULT 'once',
      last_sent_at TEXT,
      sent_count_in_cycle INTEGER NOT NULL DEFAULT 0,
      max_sends_per_cycle INTEGER NOT NULL DEFAULT 2,
      status TEXT NOT NULL DEFAULT 'active'
    );

    CREATE TABLE IF NOT EXISTS facilities (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      name TEXT NOT NULL,
      name_ta TEXT,
      slot_minutes INTEGER NOT NULL DEFAULT 180,
      deposit_paise INTEGER NOT NULL DEFAULT 0,
      charge_paise INTEGER NOT NULL DEFAULT 0,
      rules TEXT,
      rules_ta TEXT,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS facility_bookings (
      id TEXT PRIMARY KEY,
      facility_id TEXT NOT NULL,
      association_id TEXT NOT NULL,
      flat_id TEXT NOT NULL,
      booked_by TEXT NOT NULL,
      booking_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      purpose TEXT,
      deposit_paise INTEGER NOT NULL DEFAULT 0,
      charge_paise INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'confirmed',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS visitors (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      flat_id TEXT NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      expected_time TEXT NOT NULL,
      gate_status TEXT NOT NULL DEFAULT 'pre_approved',
      retention_until TEXT NOT NULL,
      logged_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS move_slots (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      flat_id TEXT NOT NULL,
      move_type TEXT NOT NULL,
      slot_date TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      lift_reserved INTEGER NOT NULL DEFAULT 1,
      deposit_paise INTEGER NOT NULL DEFAULT 0,
      sticker_no TEXT,
      checklist_notes TEXT,
      status TEXT NOT NULL DEFAULT 'scheduled',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS domestic_help (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      flat_ids_csv TEXT,
      valid_from TEXT NOT NULL,
      valid_until TEXT,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS community_posts (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      flat_label TEXT,
      author_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS period_locks (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      period_label TEXT NOT NULL,
      locked_from TEXT NOT NULL,
      locked_to TEXT NOT NULL,
      locked_by TEXT NOT NULL,
      outgoing_treasurer TEXT,
      incoming_treasurer TEXT,
      opening_bank_paise INTEGER NOT NULL DEFAULT 0,
      closing_bank_paise INTEGER NOT NULL DEFAULT 0,
      closing_cash_paise INTEGER NOT NULL DEFAULT 0,
      handover_notes TEXT,
      checklist_json TEXT,
      locked_at TEXT NOT NULL
    );

    -- APPEND-ONLY HASH-CHAINED AUDIT LOG
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      action TEXT NOT NULL,
      actor_id TEXT,
      actor_role TEXT,
      entity_type TEXT,
      entity_id TEXT,
      summary TEXT NOT NULL,
      meta_json TEXT,
      created_at TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      hash TEXT NOT NULL,
      UNIQUE(association_id, seq)
    );

    CREATE TRIGGER IF NOT EXISTS trg_audit_no_update
    BEFORE UPDATE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_audit_no_delete
    BEFORE DELETE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is append-only');
    END;

    CREATE TABLE IF NOT EXISTS consent_logs (
      id TEXT PRIMARY KEY,
      association_id TEXT NOT NULL,
      viewer_id TEXT NOT NULL,
      target_flat_id TEXT NOT NULL,
      field TEXT NOT NULL,
      reason TEXT,
      logged_at TEXT NOT NULL
    );
  `);
}
