# Kuzhu Kanakku · குழு கணக்கு

A **private, ad-free, zero-tracking, self-hostable, bilingual (Tamil & English)** apartment association manager built for residential associations in India.

> **Important Disclaimer:** Kuzhu Kanakku is a record-keeping tool only. It **never processes payments** and provides **no legal, tax, or accounting advice**. GST, TDS, audit, registration, and bylaw obligations are reminders and document storage only — always verify current law and statutory formats against your association's registered bylaws, your state's law, and a qualified professional (CA / advocate).

---

## Key Features & Principles

1. **Append-Only Double-Entry Ledger (`shared/modules/ledger.ts`)**: All financial amounts are stored strictly as **integer paise** (`1 INR = 100 paise`). SQLite `BEFORE UPDATE` and `BEFORE DELETE` triggers physically block modification or deletion of ledger entries and audit logs. Corrections use immutable reversing entries linked via `reverses_event_id` with a mandatory reason. Every event is SHA-256 hash-chained.
2. **Records Only — No Payment Handling**: Residents pay directly into the association's own bank account (UPI, NEFT/IMPS, cheque, or cash). The app renders a local **UPI QR** (`upi://pay?...`) and issues numbered receipts (PDF, print-ready Tamil/English HTML, and WhatsApp click-to-chat share).
3. **Transparency with Privacy**: All residents see aggregate finances (income, expenses by category, bank balance, collection rate, sinking/corpus reserves) and their own flat's ledger. Flat-wise dues of other flats are server-restricted to `treasurer`, `president`, `secretary`, `auditor`, and `admin`. No defaulter lists are ever published.
4. **Segregation of Duties**: Expenses above the configurable threshold (demo: ₹15,000) require two office-bearer approvals. A requester cannot approve their own payment or write-off. Period locks and treasurer handover reports prevent backdated edits into closed periods.
5. **Bilingual (Tamil + English) & Accessible PWA**: Mobile-first design with ≥48px touch targets for older residents, self-hosted `IBM Plex Sans` + `Noto Sans Tamil` fonts (zero external font CDNs), instant language switching, Tamil/English/Tanglish phonetic search (`thanni` → `தண்ணீர்`, `lift` → `மின்தூக்கி`), **Tamil Voice Entry** (`SpeechRecognition` `ta-IN`) with confirm review screen, Service Worker offline shell caching, and Web App Manifest.
6. **Complete Association Operations**:
   - Association profile, blocks/flats, occupancy history (move-in/out without losing history), consent-logged contact reveal, invite codes & QR
   - Dues structures (flat, area, mixed, sinking, corpus, parking, levies) linked to resolutions
   - Expenses, vendor directory (private committee ratings), budget vs actual
   - Local bank statement import (CSV / text-PDF) with flat match suggestions and explicit treasurer confirm screen
   - Notices with `Seen` acknowledgements (block counts; pending list committee-only), emergency helplines, WhatsApp click-to-chat, and advisory polls
   - Complaint workflow with SLA overdue alerts, "Me too" duplicate counting, **private neighbour mediation**, anonymous option, and AGM aggregate stats
   - Vendor contracts & AMCs (visits promised vs delivered), Asset Register with scannable QR labels, preventive maintenance, and side-by-side tender quotes
   - Meetings with quorum tracking, `.ics` calendar feeds, decisions/resolutions register, bylaws FAQ, and compliance reminders
   - Facility booking (conflict prevention + `.ics`), minimal visitor pre-approval (14-day retention), move-in/out slots, domestic help register, and community sharing board (tools/skills/lost & found)
   - Reports: Year-End Auditor Pack PDF, Excel (`.xlsx`), CSV (with formula-injection defense), dues ageing (committee-only), AES-256-GCM encrypted backups
   - Optional local-model AI helper (`AI_ENABLED=false` by default) with prompt-injection boundaries and prompt preview

---

## Single-Constant Rename

To rename the app everywhere, edit `APP_NAME` and `APP_NAME_TA` in [`shared/config.ts`](shared/config.ts).

---

## Quick Start (Local Development)

Requires **Node.js >= 22.13** (uses built-in `node:sqlite`, zero native compiler needed).

```bash
cp .env.example .env
npm install
npm run build
npm start
```

Open **http://localhost:3000**. On first run with `AUTO_SEED_DEMO=true`, a fictional **62-flat demo association** (*Kaveri Garden Apartments Association* / *காவேரி கார்டன் அடுக்குமாடி சங்கம்*) is automatically seeded with 9 months of dues/receipts, expenses, an imported bank statement, urgent notices, open/private complaints, a Lift AMC nearing renewal, AGM minutes, facility bookings, and a locked prior-year treasurer handover.

### Demo Accounts (Password: `demo`)
- `treasurer@kaveri.demo` — Treasurer (Meenakshi Sundaram, A-204)
- `president@kaveri.demo` — President (Raghavan Iyer, A-101)
- `secretary@kaveri.demo` — Secretary (Kavitha Natarajan, B-302)
- `committee@kaveri.demo` — Committee Member (Senthil Kumar, C-105)
- `auditor@kaveri.demo` — Read-only Auditor (CA Lakshmi Narayanan)
- `resident@kaveri.demo` — Owner Resident (Arun Prakash, B-204) — also member of a 2nd demo association!
- `tenant@kaveri.demo` — Tenant Resident (Priya Venkatesh, C-401, Tamil default)
- `staff@kaveri.demo` — Security / Facility Staff (Murugan S)
- `admin@kaveri.demo` — Admin (Anandhi Raj, A-404)

### Single-Container Docker Deployment

```bash
docker compose up --build -d
```

Data persists in the `/data` volume (`kuzhu-kanakku.sqlite`, uploads, encrypted backups).

---

## Reusable Modules

Built cleanly as self-contained reusable modules inside `shared/`:
- [`shared/modules/ledger.ts`](shared/modules/ledger.ts) — Append-only double-entry ledger, integer paise math, trial balance, reversals, and bank statement match scorer
- [`shared/modules/reminders.ts`](shared/modules/reminders.ts) — Quiet hours, frequency caps, bilingual polite templates, WhatsApp/SMS click-to-chat URLs, and `.ics` calendar generator
- [`shared/modules/circles.ts`](shared/modules/circles.ts) — Circles, multi-association membership model, and 8-role server-enforced permission matrix
- [`shared/tamil.ts`](shared/tamil.ts) — Tamil Unicode normalization & Tanglish phonetic concept search
- [`shared/security.ts`](shared/security.ts) — CSV formula-injection defense, PII masking, UPI URI builder, and magic-byte upload validation

---

## Privacy & DPDP Act Alignment

- **Zero ads, zero trackers, zero third-party requests** (enforced via strict CSP in `server/middleware.ts`).
- Under India's Digital Personal Data Protection (DPDP) Act, the residential association acts as the **Data Fiduciary** for its members' records (plain-language note, **not legal advice**).
- Phone numbers are masked by default; revealing a contact logs a consent/audit entry (`consent_logs` + `audit_logs`).
- Full personal JSON export (`/api/reports/privacy-export`) and soft-deletion (`/api/reports/deletion-request`) preserving anonymized financial records for statutory audit integrity.
- Visitor logs keep only minimum fields (name, flat, time) with short retention (`retention_until`). No cameras or biometrics.

---

## Verification & Evaluation Status

### Automated Tests Run Locally (`npm test`)
- **Property-based ledger correctness (`fast-check`)**: Verified across 50 randomized sequences of charges, payments, and expenses — balanced double-entry (`totalDebitPaise === totalCreditPaise`), exact reversal balance restoration, zero floating-point drift.
- **Database immutability & hash chain**: Verified SQLite `BEFORE UPDATE` / `BEFORE DELETE` triggers block direct mutation of `ledger_events` and `audit_logs`, period locks reject backdated writes, and SHA-256 chains verify cleanly.
- **Authorization & segregation of duties**: Verified 401 unauthenticated rejection, 403 resident isolation on `/api/ledger/flats-dues`, 403 ID-guessing protection on `/api/ledger/flat/:id` and private complaints, and 403 self-approval block for treasurers above threshold.
- **Workflows & outputs**: Verified facility double-booking conflict prevention (409), Tamil/Tanglish search, CSV formula neutralization, PDF magic-byte check, bank CSV parser + flat suggestion scoring, genuine `%PDF` receipt output, and print-ready Tamil HTML receipt output.

### Honest Field-Evaluation Status (Pending Real-World Deployment)
The following real-world evaluation milestones from the specification **have not yet been executed** with live associations and are **not claimed as completed**:
- Reconstructing 12 months of a real association's anonymised books against a treasurer's ledger
- Precision/recall benchmarking of bank import matching on ≥500 real anonymised bank credits
- 3-month live pilot in ≥2 real associations (small + 100+ flats)
- Usability testing with ≥15 residents and 4 office bearers on low-end Android devices
- External Chartered Accountant sign-off on report formats and year-end pack

The in-app **Audit & Privacy → Pilot & Evaluation Readiness Metrics** endpoint (`/api/evaluation/metrics`) tracks ledger chain integrity, trial balance, average notice acknowledgement rate, complaint median resolution time, bank match suggestion rate, and zero third-party trackers to support field pilots once deployed.

---

## Statutory & Legal Source Verification Note

Because state apartment/cooperative laws, GST thresholds, TDS rates, and fire/lift inspection schedules change over time, **no statutory rates or filing rules are hardcoded**. All dues structures, late fees, approval thresholds, quiet hours, and compliance dates are editable data linked to resolutions. Verify current requirements directly with:
- Your state's official Apartment Ownership / Cooperative Societies portal (e.g., Tamil Nadu Societies Registration Act / Tamil Nadu Apartment Ownership Act)
- CBIC GST portal / Income Tax India portal (for TDS/exemption confirmation with a CA)
- Tamil Nadu Lifts & Escalators / Fire & Rescue Services portals
