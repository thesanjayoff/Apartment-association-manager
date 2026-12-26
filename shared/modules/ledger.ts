/**
 * Reusable Append-Only Double-Entry Ledger Module
 * -----------------------------------------------
 * - All monetary amounts are strictly integer paise (1 INR = 100 paise).
 * - Financial events are immutable. Corrections are reversing entries linked via reversesEventId.
 * - Balanced double-entry postings allow automatic trial balance & reconciliation checks.
 * - Designed to be portable across khata, home manager, and association accounting apps.
 */

export type FundType = 'general' | 'sinking' | 'corpus';

export type LedgerEntryType =
  | 'opening_balance'
  | 'charge'
  | 'payment'
  | 'reversal'
  | 'adjustment'
  | 'waiver'
  | 'write_off'
  | 'expense'
  | 'refund'
  | 'fund_transfer';

export type AccountType = 'asset' | 'liability' | 'income' | 'expense' | 'equity';

export interface LedgerAccount {
  code: string;
  nameEn: string;
  nameTa: string;
  type: AccountType;
  fund?: FundType;
}

export const DEFAULT_CHART_OF_ACCOUNTS: LedgerAccount[] = [
  // Assets
  { code: '1010', nameEn: 'Cash in Hand', nameTa: 'கையிருப்புப் பணம்', type: 'asset', fund: 'general' },
  { code: '1020', nameEn: 'Bank Account (Operating)', nameTa: 'வங்கிக் கணக்கு (இயக்கம்)', type: 'asset', fund: 'general' },
  { code: '1030', nameEn: 'Sinking Fund Bank / FD', nameTa: 'மூழ்கும் நிதி வங்கி / வைப்பு', type: 'asset', fund: 'sinking' },
  { code: '1040', nameEn: 'Corpus Fund Bank / FD', nameTa: 'மூலதன நிதி வங்கி / வைப்பு', type: 'asset', fund: 'corpus' },
  { code: '1100', nameEn: 'Maintenance Dues Receivable', nameTa: 'வரவேண்டிய பராமரிப்புக் கட்டணம்', type: 'asset', fund: 'general' },
  { code: '1110', nameEn: 'Cheques in Clearing', nameTa: 'தீர்வுக்கான காசோலைகள்', type: 'asset', fund: 'general' },
  // Liabilities
  { code: '2010', nameEn: 'Advance Maintenance Received', nameTa: 'முன்பண பராமரிப்புத் தொகை', type: 'liability', fund: 'general' },
  { code: '2020', nameEn: 'Facility & Move Deposits', nameTa: 'வசதி / குடிபெயர்வு வைப்புத் தொகை', type: 'liability', fund: 'general' },
  { code: '2030', nameEn: 'Suspense (Unmatched Bank Credits)', nameTa: 'பொருந்தாத வங்கி வரவுகள்', type: 'liability', fund: 'general' },
  // Equity / Reserves
  { code: '3010', nameEn: 'General Reserve', nameTa: 'பொது நிதி', type: 'equity', fund: 'general' },
  { code: '3020', nameEn: 'Sinking Fund Reserve', nameTa: 'மூழ்கும் நிதி இருப்பு', type: 'equity', fund: 'sinking' },
  { code: '3030', nameEn: 'Corpus Fund Reserve', nameTa: 'மூலதன நிதி இருப்பு', type: 'equity', fund: 'corpus' },
  // Income
  { code: '4010', nameEn: 'Monthly Maintenance Income', nameTa: 'மாதாந்திர பராமரிப்பு வருமானம்', type: 'income', fund: 'general' },
  { code: '4020', nameEn: 'Parking Charges Income', nameTa: 'வாகன நிறுத்தக் கட்டணம்', type: 'income', fund: 'general' },
  { code: '4030', nameEn: 'Amenity / Facility Charges', nameTa: 'வசதி பயன்பாட்டுக் கட்டணம்', type: 'income', fund: 'general' },
  { code: '4040', nameEn: 'One-Off Levy Income', nameTa: 'சிறப்புத் தீர்வை வருமானம்', type: 'income', fund: 'general' },
  { code: '4050', nameEn: 'Late Fee Income', nameTa: 'தாமதக் கட்டண வருமானம்', type: 'income', fund: 'general' },
  { code: '4060', nameEn: 'Sinking Fund Contribution', nameTa: 'மூழ்கும் நிதி பங்களிப்பு', type: 'income', fund: 'sinking' },
  { code: '4070', nameEn: 'Corpus Fund Contribution', nameTa: 'மூலதன நிதி பங்களிப்பு', type: 'income', fund: 'corpus' },
  { code: '4090', nameEn: 'Miscellaneous / Interest Income', nameTa: 'இதர / வட்டி வருமானம்', type: 'income', fund: 'general' },
  // Expenses
  { code: '5010', nameEn: 'Security Services', nameTa: 'பாதுகாப்புச் சேவைகள்', type: 'expense', fund: 'general' },
  { code: '5020', nameEn: 'Housekeeping', nameTa: 'தூய்மைப் பணி', type: 'expense', fund: 'general' },
  { code: '5030', nameEn: 'Lift Maintenance & AMC', nameTa: 'மின்தூக்கிப் பராமரிப்பு', type: 'expense', fund: 'general' },
  { code: '5040', nameEn: 'Generator & Diesel', nameTa: 'மின்னாக்கி மற்றும் டீசல்', type: 'expense', fund: 'general' },
  { code: '5050', nameEn: 'Common Area Electricity', nameTa: 'பொதுப் பகுதி மின்சாரம்', type: 'expense', fund: 'general' },
  { code: '5060', nameEn: 'Water & Tanker', nameTa: 'குடிநீர் மற்றும் டேங்கர்', type: 'expense', fund: 'general' },
  { code: '5070', nameEn: 'Repairs & Plumbing', nameTa: 'பழுது மற்றும் குழாய் பணி', type: 'expense', fund: 'general' },
  { code: '5080', nameEn: 'Garden & Landscaping', nameTa: 'தோட்டப் பராமரிப்பு', type: 'expense', fund: 'general' },
  { code: '5090', nameEn: 'Insurance', nameTa: 'காப்பீடு', type: 'expense', fund: 'general' },
  { code: '5100', nameEn: 'Statutory & Audit Fees', nameTa: 'சட்ட மற்றும் தணிக்கை கட்டணம்', type: 'expense', fund: 'general' },
  { code: '5110', nameEn: 'Community Events', nameTa: 'சமூக நிகழ்வுகள்', type: 'expense', fund: 'general' },
  { code: '5120', nameEn: 'Waivers & Write-offs', nameTa: 'தள்ளுபடி மற்றும் தள்ளுபடி இழப்பு', type: 'expense', fund: 'general' },
  { code: '5190', nameEn: 'Miscellaneous Expense', nameTa: 'இதர செலவுகள்', type: 'expense', fund: 'general' },
];

export const EXPENSE_CATEGORY_TO_ACCOUNT: Record<string, string> = {
  security: '5010',
  housekeeping: '5020',
  lift: '5030',
  generator: '5040',
  power: '5050',
  water: '5060',
  repairs: '5070',
  garden: '5080',
  insurance: '5090',
  statutory: '5100',
  events: '5110',
  miscellaneous: '5190',
};

export interface LedgerEvent {
  id: string;
  associationId: string;
  seq: number;
  entryType: LedgerEntryType;
  debitAccount: string;
  creditAccount: string;
  amountPaise: number; // Strictly positive integer paise
  fund: FundType;
  flatId: string | null;
  period: string | null; // e.g. "2026-12"
  occurredAt: string; // ISO date YYYY-MM-DD
  recordedAt: string; // ISO timestamp
  recordedBy: string;
  approvedBy: string | null;
  referenceType: string | null; // receipt, bill, expense, resolution, bank_tx, etc.
  referenceId: string | null;
  reversesEventId: string | null;
  resolutionId: string | null;
  description: string;
  reason: string | null;
  prevHash: string;
  hash: string;
}

export function assertSafePositivePaise(value: number, label = 'amountPaise'): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive safe integer in paise. Got: ${value}`);
  }
}

export function parseRupeesToPaise(input: string | number): number {
  const raw = typeof input === 'number' ? input.toFixed(2) : String(input).replace(/[,₹\s]/g, '').trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(raw)) {
    throw new Error(`Invalid currency amount: "${input}"`);
  }
  const negative = raw.startsWith('-');
  const unsigned = negative ? raw.slice(1) : raw;
  const [rupeesStr, paiseStr = ''] = unsigned.split('.');
  const rupees = Number(rupeesStr);
  const paise = Number(paiseStr.padEnd(2, '0'));
  const total = rupees * 100 + paise;
  if (!Number.isSafeInteger(total)) {
    throw new Error(`Amount overflows safe integer paise: "${input}"`);
  }
  return negative ? -total : total;
}

export function formatINR(paise: number, options?: { showSign?: boolean; compact?: boolean }): string {
  const sign = paise < 0 ? '-' : options?.showSign && paise > 0 ? '+' : '';
  const abs = Math.abs(Math.trunc(paise));
  if (options?.compact && abs >= 10000000) {
    return `${sign}₹${(abs / 10000000).toFixed(2)} Cr`;
  }
  if (options?.compact && abs >= 100000) {
    return `${sign}₹${(abs / 100000).toFixed(1)} L`;
  }
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  const formatted = new Intl.NumberFormat('en-IN').format(rupees);
  return rem === 0 ? `${sign}₹${formatted}` : `${sign}₹${formatted}.${String(rem).padStart(2, '0')}`;
}

/**
 * Pure calculation of flat balance from immutable ledger events.
 * Positive balance => flat owes association (receivable).
 * Negative balance => flat has advance credit.
 */
export function computeFlatBalancePaise(events: LedgerEvent[], flatId: string): number {
  let balance = 0;
  for (const ev of events) {
    if (ev.flatId !== flatId) continue;
    // Debits to 1100 (Receivable) increase what the flat owes.
    if (ev.debitAccount === '1100') balance += ev.amountPaise;
    // Credits to 1100 (Receivable) decrease what the flat owes (payments, waivers, write-offs, charge reversals).
    if (ev.creditAccount === '1100') balance -= ev.amountPaise;
    // Advance maintenance liability (2010): credits reduce net due (credit balance), debits apply advance.
    if (ev.creditAccount === '2010') balance -= ev.amountPaise;
    if (ev.debitAccount === '2010') balance += ev.amountPaise;
  }
  return balance;
}

export interface AccountBalanceMap {
  [code: string]: {
    debitPaise: number;
    creditPaise: number;
    netPaise: number; // Debit - Credit
  };
}

/**
 * Trial balance across all events. Sum of all debitPaise MUST equal sum of all creditPaise.
 */
export function computeTrialBalance(events: LedgerEvent[]): {
  accounts: AccountBalanceMap;
  totalDebitPaise: number;
  totalCreditPaise: number;
  isBalanced: boolean;
} {
  const accounts: AccountBalanceMap = {};
  let totalDebitPaise = 0;
  let totalCreditPaise = 0;

  for (const ev of events) {
    if (!accounts[ev.debitAccount]) accounts[ev.debitAccount] = { debitPaise: 0, creditPaise: 0, netPaise: 0 };
    if (!accounts[ev.creditAccount]) accounts[ev.creditAccount] = { debitPaise: 0, creditPaise: 0, netPaise: 0 };
    accounts[ev.debitAccount].debitPaise += ev.amountPaise;
    accounts[ev.debitAccount].netPaise += ev.amountPaise;
    accounts[ev.creditAccount].creditPaise += ev.amountPaise;
    accounts[ev.creditAccount].netPaise -= ev.amountPaise;
    totalDebitPaise += ev.amountPaise;
    totalCreditPaise += ev.amountPaise;
  }

  return {
    accounts,
    totalDebitPaise,
    totalCreditPaise,
    isBalanced: totalDebitPaise === totalCreditPaise,
  };
}

export function computeSummaryFinances(events: LedgerEvent[]): {
  cashAndBankPaise: number;
  operatingBankPaise: number;
  cashInHandPaise: number;
  sinkingFundPaise: number;
  corpusFundPaise: number;
  receivablePaise: number;
  advancePaise: number;
  suspensePaise: number;
  totalIncomePaise: number;
  totalExpensePaise: number;
  surplusPaise: number;
  expensesByAccount: Record<string, number>;
  incomeByAccount: Record<string, number>;
} {
  const tb = computeTrialBalance(events);
  const net = (code: string) => tb.accounts[code]?.netPaise ?? 0;

  const cashInHandPaise = net('1010');
  const operatingBankPaise = net('1020');
  const sinkingFundPaise = net('1030') + Math.max(0, -net('3020'));
  const corpusFundPaise = net('1040') + Math.max(0, -net('3030'));
  const receivablePaise = net('1100');
  const advancePaise = -net('2010');
  const suspensePaise = -net('2030');

  let totalIncomePaise = 0;
  let totalExpensePaise = 0;
  const expensesByAccount: Record<string, number> = {};
  const incomeByAccount: Record<string, number> = {};

  for (const [code, bal] of Object.entries(tb.accounts)) {
    if (code.startsWith('4')) {
      const inc = -bal.netPaise; // Income accounts are credit-normal
      incomeByAccount[code] = inc;
      totalIncomePaise += inc;
    } else if (code.startsWith('5')) {
      const exp = bal.netPaise; // Expense accounts are debit-normal
      expensesByAccount[code] = exp;
      totalExpensePaise += exp;
    }
  }

  return {
    cashAndBankPaise: cashInHandPaise + operatingBankPaise + net('1030') + net('1040'),
    operatingBankPaise,
    cashInHandPaise,
    sinkingFundPaise,
    corpusFundPaise,
    receivablePaise,
    advancePaise,
    suspensePaise,
    totalIncomePaise,
    totalExpensePaise,
    surplusPaise: totalIncomePaise - totalExpensePaise,
    expensesByAccount,
    incomeByAccount,
  };
}

/**
 * Pure builder for a reversing entry payload — swaps debit and credit so prior balance is restored exactly.
 */
export function buildReversalPayload(
  original: Pick<LedgerEvent, 'id' | 'associationId' | 'debitAccount' | 'creditAccount' | 'amountPaise' | 'fund' | 'flatId' | 'period' | 'description'>,
  actorId: string,
  reason: string,
  occurredAt: string
) {
  if (!reason.trim()) {
    throw new Error('A reason is mandatory when creating a reversing entry.');
  }
  return {
    associationId: original.associationId,
    entryType: 'reversal' as const,
    debitAccount: original.creditAccount,
    creditAccount: original.debitAccount,
    amountPaise: original.amountPaise,
    fund: original.fund,
    flatId: original.flatId,
    period: original.period,
    occurredAt,
    recordedBy: actorId,
    reversesEventId: original.id,
    description: `Reversal of: ${original.description}`,
    reason: reason.trim(),
  };
}

export function buildStatementConfirmMatch(params: {
  txAmountPaise: number;
  txDescription: string;
  txReference: string;
  flatNumber: string;
  residentName: string;
  flatBalancePaise: number;
}): { score: number; reasons: string[]; confidence: 'high' | 'medium' | 'low' } {
  const desc = `${params.txDescription} ${params.txReference}`.toLowerCase();
  const flatClean = params.flatNumber.toLowerCase().replace(/[^a-z0-9]/g, '');
  const descClean = desc.replace(/[^a-z0-9]/g, '');
  const reasons: string[] = [];
  let score = 0;

  if (flatClean && descClean.includes(flatClean)) {
    score += 50;
    reasons.push(`Flat ${params.flatNumber} in reference`);
  }
  if (params.flatBalancePaise > 0 && params.txAmountPaise === params.flatBalancePaise) {
    score += 35;
    reasons.push('Exact match with current due');
  } else if (params.flatBalancePaise > 0 && Math.abs(params.txAmountPaise - params.flatBalancePaise) <= 100) {
    score += 15;
    reasons.push('Near match with due');
  }
  const tokens = params.residentName
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  const nameHits = tokens.filter((t) => desc.includes(t));
  if (nameHits.length > 0) {
    score += Math.min(35, nameHits.length * 20);
    reasons.push(`Name match (${nameHits.join(', ')})`);
  }

  const capped = Math.min(100, score);
  return {
    score: capped,
    reasons,
    confidence: capped >= 70 ? 'high' : capped >= 40 ? 'medium' : 'low',
  };
}
