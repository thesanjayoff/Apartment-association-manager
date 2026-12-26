/**
 * Reusable Reminder Library
 * -------------------------
 * Handles quiet hours, frequency caps, gentle bilingual templates,
 * WhatsApp/SMS click-to-chat URL builders, preventive maintenance cadences,
 * and RFC-5545 iCalendar (.ics) generation. Zero external servers or APIs.
 */

export type ReminderRecurrence = 'once' | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly';

export interface QuietHoursConfig {
  startHour: number; // 0..23, e.g. 21 (9 PM)
  endHour: number; // 0..23, e.g. 8 (8 AM)
}

export interface ReminderRule {
  id: string;
  title: string;
  titleTa?: string;
  category: 'dues' | 'compliance' | 'contract' | 'asset_pm' | 'meeting' | 'notice';
  dueDate: string; // YYYY-MM-DD
  leadDays: number;
  recurrence: ReminderRecurrence;
  lastSentAt?: string | null;
  sentCountInCycle?: number;
  maxSendsPerCycle: number;
  status: 'active' | 'snoozed' | 'done';
}

export const DEFAULT_QUIET_HOURS: QuietHoursConfig = {
  startHour: 21,
  endHour: 8,
};

export function isWithinQuietHours(date: Date, config: QuietHoursConfig = DEFAULT_QUIET_HOURS): boolean {
  const hour = date.getHours();
  if (config.startHour === config.endHour) return false;
  if (config.startHour > config.endHour) {
    // Wraps midnight (e.g. 21 -> 8)
    return hour >= config.startHour || hour < config.endHour;
  }
  return hour >= config.startHour && hour < config.endHour;
}

export function canSendReminder(
  rule: ReminderRule,
  now: Date = new Date(),
  quietHours: QuietHoursConfig = DEFAULT_QUIET_HOURS,
  overrideUrgent = false
): { allowed: boolean; reason?: string } {
  if (rule.status !== 'active') return { allowed: false, reason: 'Reminder is not active' };
  if ((rule.sentCountInCycle ?? 0) >= rule.maxSendsPerCycle) {
    return { allowed: false, reason: `Frequency cap reached (${rule.maxSendsPerCycle} per cycle)` };
  }
  if (!overrideUrgent && isWithinQuietHours(now, quietHours)) {
    return { allowed: false, reason: `Quiet hours active (${quietHours.startHour}:00–${quietHours.endHour}:00)` };
  }
  return { allowed: true };
}

export function daysUntilDate(dateStr: string, fromDate: Date = new Date()): number {
  const target = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`).getTime();
  const today = new Date(`${fromDate.toISOString().slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

export function nextOccurrenceDate(currentDateStr: string, recurrence: ReminderRecurrence): string | null {
  if (recurrence === 'once') return null;
  const d = new Date(`${currentDateStr.slice(0, 10)}T00:00:00Z`);
  if (recurrence === 'monthly') d.setUTCMonth(d.getUTCMonth() + 1);
  if (recurrence === 'quarterly') d.setUTCMonth(d.getUTCMonth() + 3);
  if (recurrence === 'half_yearly') d.setUTCMonth(d.getUTCMonth() + 6);
  if (recurrence === 'yearly') d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export function formatWhatsAppUrl(phoneDigits: string | null | undefined, message: string): string {
  const cleaned = (phoneDigits || '').replace(/\D/g, '');
  const text = encodeURIComponent(message);
  if (cleaned.length === 10) return `https://wa.me/91${cleaned}?text=${text}`;
  if (cleaned.length >= 11) return `https://wa.me/${cleaned}?text=${text}`;
  return `https://wa.me/?text=${text}`;
}

export function formatSmsUrl(phoneDigits: string | null | undefined, message: string): string {
  const cleaned = (phoneDigits || '').replace(/\D/g, '');
  return `sms:${cleaned}?body=${encodeURIComponent(message)}`;
}

export function buildPoliteDueReminder(params: {
  lang: 'en' | 'ta';
  associationName: string;
  flatNumber: string;
  residentName: string;
  amountFormatted: string;
  periodLabel: string;
  upiId?: string;
}): string {
  if (params.lang === 'ta') {
    const upiLine = params.upiId ? `\nUPI ID: ${params.upiId}` : '';
    return `வணக்கம் ${params.residentName},\n\n${params.associationName} — அடுக்குமாடி ${params.flatNumber}க்கான ${params.periodLabel} பராமரிப்புக் கட்டண நிலுவை ${params.amountFormatted} எனப் பதிவு செய்யப்பட்டுள்ளது.${upiLine}\n\nஏற்கனவே செலுத்தியிருந்தால், தயவுசெய்து இந்த நினைவூட்டலைப் புறக்கணிக்கவும் மற்றும் பரிவர்த்தனை எண்ணைப் பகிரவும். நன்றி!`;
  }
  const upiLine = params.upiId ? `\nUPI ID: ${params.upiId}` : '';
  return `Vanakkam ${params.residentName},\n\nA gentle reminder from ${params.associationName}: maintenance due for Flat ${params.flatNumber} (${params.periodLabel}) is recorded as ${params.amountFormatted}.${upiLine}\n\nIf you have already paid, please disregard this note and share your transaction reference so we can issue your receipt. Thank you!`;
}

export function buildReceiptShareText(params: {
  lang: 'en' | 'ta';
  associationName: string;
  receiptNo: string;
  flatNumber: string;
  amountFormatted: string;
  paidDate: string;
  mode: string;
  reference?: string;
}): string {
  if (params.lang === 'ta') {
    return `${params.associationName} — ரசீது #${params.receiptNo}\nவீடு: ${params.flatNumber}\nதொகை: ${params.amountFormatted}\nதேதி: ${params.paidDate}\nமுறை: ${params.mode}${params.reference ? `\nகுறிப்பு: ${params.reference}` : ''}\nநன்றி!`;
  }
  return `${params.associationName} — Receipt #${params.receiptNo}\nFlat: ${params.flatNumber}\nAmount: ${params.amountFormatted}\nDate: ${params.paidDate}\nMode: ${params.mode}${params.reference ? `\nRef: ${params.reference}` : ''}\nThank you!`;
}

export function buildNoticeShareText(params: {
  lang: 'en' | 'ta';
  associationName: string;
  title: string;
  body: string;
  priority: string;
  appUrl?: string;
}): string {
  const prefix = params.priority === 'emergency' ? '🚨 ' : params.priority === 'urgent' ? '⚠️ ' : '📢 ';
  const footer = params.appUrl ? `\n\n${params.lang === 'ta' ? 'செயலியில் "பார்த்தேன்" எனப் பதிவு செய்க:' : 'Please acknowledge in the app:'} ${params.appUrl}` : '';
  return `${prefix}${params.associationName}\n*${params.title}*\n\n${params.body}${footer}`;
}

export interface IcsEventInput {
  uid: string;
  summary: string;
  description?: string;
  location?: string;
  startIso: string; // e.g. 2026-12-30T10:30:00Z
  endIso: string;
}

function escapeIcsText(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function toIcsDate(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function generateIcsCalendar(calendarName: string, events: IcsEventInput[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kuzhu Kanakku//Association Manager//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];
  for (const ev of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeIcsText(ev.uid)}`,
      `DTSTAMP:${toIcsDate(new Date().toISOString())}`,
      `DTSTART:${toIcsDate(ev.startIso)}`,
      `DTEND:${toIcsDate(ev.endIso)}`,
      `SUMMARY:${escapeIcsText(ev.summary)}`
    );
    if (ev.description) lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    if (ev.location) lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
