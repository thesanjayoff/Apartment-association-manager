import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import { openDatabase } from '../server/db.js';
import { seedDemoIfEmpty, DEMO_PASSWORD } from '../server/seed.js';
import { createApp } from '../server/app.js';
import { bilingualSearchMatch } from '../shared/tamil.js';
import { buildCsvDocument, sanitizeCsvCell, validateMagicBytes } from '../shared/security.js';
import { canSendReminder, formatWhatsAppUrl, isWithinQuietHours, generateIcsCalendar } from '../shared/modules/reminders.js';
import { parseBankCsv, suggestFlatMatchForCredit } from '../server/bankParser.js';
import { generateReceiptPdfBuffer, renderPrintableReceiptHtml } from '../server/pdf.js';

let server: Server;
let baseUrl = '';

async function loginAs(email: string): Promise<string> {
  const r = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: email, password: DEMO_PASSWORD }),
  });
  expect(r.status).toBe(200);
  const data = (await r.json()) as { token: string };
  return data.token;
}

describe('Authorization Isolation, Segregation of Duties & Core Workflows', () => {
  beforeAll(async () => {
    const db = openDatabase(':memory:');
    seedDemoIfEmpty(db);
    const app = createApp(db);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr !== 'string') baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  it('rejects unauthenticated access and enforces resident privacy isolation', async () => {
    expect((await fetch(`${baseUrl}/api/dashboard`)).status).toBe(401);

    const resToken = await loginAs('resident@kaveri.demo'); // Flat B-204
    const hdr = { Authorization: `Bearer ${resToken}` };

    // Resident CAN see aggregate summary & own flat ledger
    expect((await fetch(`${baseUrl}/api/ledger/summary`, { headers: hdr })).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/ledger/my-flat`, { headers: hdr })).status).toBe(200);

    // Resident CANNOT see flat-wise dues of all flats (no defaulter list!)
    expect((await fetch(`${baseUrl}/api/ledger/flats-dues`, { headers: hdr })).status).toBe(403);

    // Resident CANNOT guess another flat ID to read its ledger!
    expect((await fetch(`${baseUrl}/api/ledger/flat/flat_A101`, { headers: hdr })).status).toBe(403);

    // Resident CAN read own flat by ID
    expect((await fetch(`${baseUrl}/api/ledger/flat/flat_B204`, { headers: hdr })).status).toBe(200);

    // Another resident (tenant C-401) CANNOT read B-204's private neighbour complaint!
    const tenantToken = await loginAs('tenant@kaveri.demo');
    const privRes = await fetch(`${baseUrl}/api/complaints/cmp_priv_noise`, {
      headers: { Authorization: `Bearer ${tenantToken}` },
    });
    expect(privRes.status).toBe(403);
  });

  it('enforces segregation of duties: treasurer cannot approve own expense above threshold', async () => {
    const tToken = await loginAs('treasurer@kaveri.demo');
    const pToken = await loginAs('president@kaveri.demo');
    const sToken = await loginAs('secretary@kaveri.demo');

    // Treasurer tries to self-approve pending ₹28,500 booster pump expense
    const selfVote = await fetch(`${baseUrl}/api/approvals/apr_pending_pump/vote`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    expect(selfVote.status).toBe(403);

    // President gives 1st approval
    const v1 = await fetch(`${baseUrl}/api/approvals/apr_pending_pump/vote`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    expect(v1.status).toBe(200);
    expect(((await v1.json()) as { status: string }).status).toBe('pending');

    // Secretary gives 2nd approval -> APPROVED & posted to ledger!
    const v2 = await fetch(`${baseUrl}/api/approvals/apr_pending_pump/vote`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${sToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    expect(v2.status).toBe(200);
    expect(((await v2.json()) as { status: string }).status).toBe('approved');
  });

  it('prevents double-booking the same facility time slot', async () => {
    const token = await loginAs('resident@kaveri.demo');
    const date = '2027-02-14';
    const hdr = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const b1 = await fetch(`${baseUrl}/api/facilities/bookings`, {
      method: 'POST', headers: hdr,
      body: JSON.stringify({ facilityId: 'fac_hall', bookingDate: date, startTime: '10:00', endTime: '13:00', purpose: 'Test 1' }),
    });
    expect(b1.status).toBe(201);
    const b2 = await fetch(`${baseUrl}/api/facilities/bookings`, {
      method: 'POST', headers: hdr,
      body: JSON.stringify({ facilityId: 'fac_hall', bookingDate: date, startTime: '12:00', endTime: '15:00', purpose: 'Overlap' }),
    });
    expect(b2.status).toBe(409);
  });

  it('supports Tamil + Tanglish transliteration search and safe CSV/PDF/iCal outputs', async () => {
    expect(bilingualSearchMatch('தண்ணீர் தொட்டி சுத்தம்', 'thanni')).toBe(true);
    expect(bilingualSearchMatch('மின்தூக்கிப் பராமரிப்பு', 'lift')).toBe(true);
    expect(bilingualSearchMatch('கணக்கு மற்றும் ரசீது', 'kanakku')).toBe(true);
    expect(bilingualSearchMatch('Garden maintenance', 'thottam')).toBe(true);

    // CSV formula injection defense
    expect(sanitizeCsvCell('=CMD("calc")')).toBe("'=CMD(\"\"calc\"\")" === "'=CMD(\"calc\")" ? "'=CMD(\"calc\")" : `"'=CMD(""calc"")"`);
    expect(buildCsvDocument(['Formula'], [['=1+1']])).toContain("'=1+1");

    // Magic bytes check rejects fake PDF
    expect(validateMagicBytes(Buffer.from('not a pdf'), 'application/pdf')).toBe(false);
    expect(validateMagicBytes(Buffer.from('%PDF-1.4\n'), 'application/pdf')).toBe(true);

    // Reminders quiet hours & frequency cap
    const lateNight = new Date('2026-12-26T22:30:00');
    expect(isWithinQuietHours(lateNight)).toBe(true);
    expect(
      canSendReminder({
        id: 'r1', title: 'Dues', category: 'dues', dueDate: '2026-12-28',
        leadDays: 3, recurrence: 'monthly', sentCountInCycle: 2, maxSendsPerCycle: 2, status: 'active',
      }).allowed
    ).toBe(false);
    expect(formatWhatsAppUrl('9840000001', 'வணக்கம்')).toContain('https://wa.me/919840000001?text=');
    expect(generateIcsCalendar('Test', [{ uid: '1', summary: 'AGM', startIso: '2027-01-10T10:00:00Z', endIso: '2027-01-10T12:00:00Z' }])).toContain('BEGIN:VCALENDAR');

    // Bank CSV parser & flat suggestion
    const csv = `Txn Date,Narration,Ref,Credit,Debit\n24/12/2026,UPI/B-204/Arun Prakash/MAINT,UPI998,3480.00,`;
    const rows = parseBankCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].amountPaise).toBe(348000);
    const match = suggestFlatMatchForCredit(rows[0], [{ id: 'b204', unitNumber: 'B-204', residentName: 'Arun Prakash', balancePaise: 348000 }]);
    expect(match.flatId).toBe('b204');
    expect(match.score).toBeGreaterThanOrEqual(70);

    // Genuine PDF binary receipt + printable Tamil HTML receipt
    const pdfBuf = await generateReceiptPdfBuffer({
      associationName: 'Kaveri Garden',
      associationNameTa: 'காவேரி கார்டன்',
      receiptNo: 'KK-2026-0001',
      flatNumber: 'B-204',
      residentName: 'Arun Prakash',
      amountPaise: 348000,
      paidDate: '2026-12-24',
      mode: 'upi',
      issuedBy: 'Treasurer',
      issuedAt: '2026-12-24T10:00:00Z',
    });
    expect(pdfBuf.subarray(0, 4).toString('ascii')).toBe('%PDF');
    const html = renderPrintableReceiptHtml({
      associationName: 'Kaveri Garden',
      associationNameTa: 'காவேரி கார்டன்',
      receiptNo: 'KK-2026-0001',
      flatNumber: 'B-204',
      residentName: 'Arun Prakash',
      amountPaise: 348000,
      paidDate: '2026-12-24',
      mode: 'upi',
      issuedBy: 'Treasurer',
      issuedAt: '2026-12-24T10:00:00Z',
    });
    expect(html).toContain('காவேரி கார்டன்');
    expect(html).toContain('பெறப்பட்ட தொகை');
  });
});
