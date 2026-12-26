/**
 * Security & Privacy Helpers
 * --------------------------
 * - CSV formula injection defense
 * - HTML escaping & safe text sanitization
 * - PII masking for bank account numbers & phone numbers
 * - Standard UPI URI builder (display QR only — app never processes payments)
 */

export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection characters (=, +, -, @, tab, CR)
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function buildCsvDocument(headers: string[], rows: unknown[][]): string {
  const bom = '\uFEFF'; // UTF-8 BOM ensures Excel opens Tamil Unicode cleanly
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((row) => row.map(sanitizeCsvCell).join(',')),
  ];
  return bom + lines.join('\r\n');
}

export function maskAccountNumber(accountNumber: string | null | undefined): string {
  if (!accountNumber) return '—';
  const digits = accountNumber.replace(/\s+/g, '');
  if (digits.length <= 4) return '••••';
  return `${'•'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export function maskPhoneNumber(phone: string | null | undefined): string {
  if (!phone) return '—';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return `${'•'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildUpiUri(params: {
  upiId: string;
  payeeName: string;
  amountPaise?: number;
  note?: string;
}): string {
  const sp = new URLSearchParams();
  sp.set('pa', params.upiId.trim());
  sp.set('pn', params.payeeName.trim().slice(0, 60));
  sp.set('cu', 'INR');
  if (params.amountPaise && Number.isSafeInteger(params.amountPaise) && params.amountPaise > 0) {
    sp.set('am', (params.amountPaise / 100).toFixed(2));
  }
  if (params.note) {
    sp.set('tn', params.note.trim().slice(0, 80));
  }
  return `upi://pay?${sp.toString()}`;
}

/**
 * Strip EXIF/metadata hints? We validate file magic bytes + extensions and cap sizes strictly.
 */
export function validateMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) return mimeType === 'text/csv' || mimeType === 'text/plain';
  const hex = buffer.subarray(0, 8).toString('hex').toLowerCase();
  if (mimeType === 'application/pdf') return hex.startsWith('25504446'); // %PDF
  if (mimeType === 'image/png') return hex.startsWith('89504e47');
  if (mimeType === 'image/jpeg') return hex.startsWith('ffd8ff');
  if (mimeType === 'image/webp') return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  if (mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return hex.startsWith('504b0304'); // ZIP
  if (mimeType === 'text/csv' || mimeType === 'text/plain') {
    // Reject binary null bytes
    return !buffer.subarray(0, Math.min(512, buffer.length)).includes(0);
  }
  return false;
}

/**
 * Prompt-injection sanitizer when optional local AI helper is enabled.
 */
export function sanitizeUntrustedForAi(text: string, maxLen = 4000): string {
  return String(text || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, maxLen);
}
