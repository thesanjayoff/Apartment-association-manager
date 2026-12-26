import { buildStatementConfirmMatch, parseRupeesToPaise } from '../shared/modules/ledger.js';

export interface ParsedBankRow {
  txDate: string; // YYYY-MM-DD
  description: string;
  reference: string;
  amountPaise: number;
  direction: 'credit' | 'debit';
}

/**
 * Sandboxed local bank statement CSV parser (treats input as untrusted).
 * Supports flexible Indian bank CSV column names:
 * Date / Txn Date / Value Date, Description / Narration / Particulars,
 * Ref / Reference / Cheque No / UTR, Credit / Deposit, Debit / Withdrawal, Amount.
 */
export function parseBankCsv(content: string): ParsedBankRow[] {
  const clean = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = clean.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const splitCsvLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  // Find header row in first 10 lines
  let headerIdx = -1;
  let headers: string[] = [];
  for (let i = 0; i < Math.min(10, lines.length); i++) {
    const cols = splitCsvLine(lines[i]).map((c) => c.toLowerCase());
    if (cols.some((c) => c.includes('date')) && cols.some((c) => c.includes('desc') || c.includes('narr') || c.includes('partic'))) {
      headerIdx = i;
      headers = cols;
      break;
    }
  }
  if (headerIdx === -1) {
    headerIdx = 0;
    headers = splitCsvLine(lines[0]).map((c) => c.toLowerCase());
  }

  const findCol = (patterns: string[]) => headers.findIndex((h) => patterns.some((p) => h.includes(p)));
  const dateCol = findCol(['date', 'txn']);
  const descCol = findCol(['desc', 'narr', 'partic', 'detail', 'remark']);
  const refCol = findCol(['ref', 'utr', 'chq', 'cheque', 'id']);
  const creditCol = findCol(['credit', 'deposit', 'cr']);
  const debitCol = findCol(['debit', 'withdraw', 'dr']);
  const amtCol = findCol(['amount']);
  const typeCol = findCol(['type', 'dr/cr']);

  const results: ParsedBankRow[] = [];
  for (let i = headerIdx + 1; i < lines.length && results.length < 2000; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 2) continue;

    const rawDate = dateCol >= 0 ? cols[dateCol] || '' : cols[0] || '';
    const txDate = normalizeDate(rawDate);
    if (!txDate) continue;

    const description = (descCol >= 0 ? cols[descCol] : cols[1] || '').slice(0, 240);
    const reference = (refCol >= 0 ? cols[refCol] : '').slice(0, 80);

    let amountPaise = 0;
    let direction: 'credit' | 'debit' = 'credit';

    if (creditCol >= 0 && cols[creditCol]) {
      const val = parseSafeMoney(cols[creditCol]);
      if (val > 0) {
        amountPaise = val;
        direction = 'credit';
      }
    }
    if (amountPaise === 0 && debitCol >= 0 && cols[debitCol]) {
      const val = parseSafeMoney(cols[debitCol]);
      if (val > 0) {
        amountPaise = val;
        direction = 'debit';
      }
    }
    if (amountPaise === 0 && amtCol >= 0 && cols[amtCol]) {
      const raw = cols[amtCol];
      const signed = parseSafeSignedMoney(raw);
      amountPaise = Math.abs(signed);
      const typeStr = typeCol >= 0 ? (cols[typeCol] || '').toLowerCase() : '';
      direction = signed < 0 || typeStr.includes('dr') || typeStr.includes('debit') ? 'debit' : 'credit';
    }

    if (amountPaise <= 0) continue;
    results.push({ txDate, description, reference, amountPaise, direction });
  }

  return results;
}

/**
 * Lightweight local PDF text extraction (safe, no shell exec, no external services)
 * for text-based bank statement PDFs. Falls back cleanly if PDF is scanned image.
 */
export function extractTextFromPdfBuffer(buffer: Buffer): string {
  const raw = buffer.toString('latin1');
  const chunks: string[] = [];
  // Extract readable text between BT ... ET PDF text operators
  const stringRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
  let match: RegExpExecArray | null;
  while ((match = stringRegex.exec(raw)) !== null && chunks.length < 5000) {
    chunks.push(match[1].replace(/\\([()\\])/g, '$1'));
  }
  return chunks.join(' ');
}

export function parseBankPdfText(text: string): ParsedBankRow[] {
  const rows: ParsedBankRow[] = [];
  // Pattern: DD/MM/YYYY or YYYY-MM-DD followed by description and amount
  const lineRe = /(\d{2}[/-]\d{2}[/-]\d{4}|\d{4}-\d{2}-\d{2})\s+(.{4,120}?)\s+(\d[\d,]*\.\d{2})\s*(CR|DR|Credit|Debit)?/gi;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(text)) !== null && rows.length < 1000) {
    const txDate = normalizeDate(m[1]);
    if (!txDate) continue;
    const amountPaise = parseSafeMoney(m[3]);
    if (amountPaise <= 0) continue;
    const dir = (m[4] || 'CR').toUpperCase().startsWith('D') ? 'debit' : 'credit';
    const desc = m[2].trim();
    const refMatch = desc.match(/(?:UPI|NEFT|IMPS|UTR|CHQ)[:/\s-]*([A-Z0-9]{4,24})/i);
    rows.push({
      txDate,
      description: desc.slice(0, 200),
      reference: refMatch ? refMatch[1] : '',
      amountPaise,
      direction: dir,
    });
  }
  return rows;
}

function parseSafeMoney(raw: string): number {
  const cleaned = raw.replace(/[,₹\s]/g, '').replace(/(cr|dr)$/i, '').trim();
  if (!cleaned) return 0;
  try {
    const val = parseRupeesToPaise(cleaned);
    return val > 0 ? val : 0;
  } catch {
    return 0;
  }
}

function parseSafeSignedMoney(raw: string): number {
  const cleaned = raw.replace(/[,₹\s]/g, '').replace(/(cr|dr)$/i, '').trim();
  if (!cleaned) return 0;
  try {
    return parseRupeesToPaise(cleaned);
  } catch {
    return 0;
  }
}

export function normalizeDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    const yyyy = dmy[3];
    if (Number(mm) >= 1 && Number(mm) <= 12 && Number(dd) >= 1 && Number(dd) <= 31) {
      return `${yyyy}-${mm}-${dd}`;
    }
  }
  return null;
}

export function suggestFlatMatchForCredit(
  tx: { amountPaise: number; description: string; reference: string },
  flats: Array<{ id: string; unitNumber: string; residentName: string; balancePaise: number }>
): { flatId: string | null; score: number; reasons: string[] } {
  let best: { flatId: string | null; score: number; reasons: string[] } = { flatId: null, score: 0, reasons: [] };
  for (const f of flats) {
    const res = buildStatementConfirmMatch({
      txAmountPaise: tx.amountPaise,
      txDescription: tx.description,
      txReference: tx.reference,
      flatNumber: f.unitNumber,
      residentName: f.residentName,
      flatBalancePaise: f.balancePaise,
    });
    if (res.score > best.score) {
      best = { flatId: res.score >= 30 ? f.id : null, score: res.score, reasons: res.reasons };
    }
  }
  return best;
}
