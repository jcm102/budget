import { addDays, format } from 'date-fns';
import type { SubscriptionBillingFrequency, SubscriptionItem } from '@/types';
import {
  formatCad,
  formatCurrency,
  getCostInCad,
  getEffectiveStatus,
  getFrequencyShortLabel,
  getSubscriptionCategoryLabel,
  isBillableSubscription,
  isNonMonthlyFrequency,
  parseLocalDate,
} from '@/app/subscriptions/lib/subscription-utils';

export function getRRuleForFrequency(frequency: SubscriptionBillingFrequency): string {
  switch (frequency) {
    case 'Weekly':
      return 'FREQ=WEEKLY;INTERVAL=1';
    case 'Bi-Weekly':
      return 'FREQ=WEEKLY;INTERVAL=2';
    case 'Monthly':
      return 'FREQ=MONTHLY;INTERVAL=1';
    case 'Quarterly':
      return 'FREQ=MONTHLY;INTERVAL=3';
    case 'Semi-Annually':
      return 'FREQ=MONTHLY;INTERVAL=6';
    case 'Annually':
      return 'FREQ=YEARLY;INTERVAL=1';
    case 'Bi-Annually':
      return 'FREQ=YEARLY;INTERVAL=2';
    default:
      return 'FREQ=MONTHLY;INTERVAL=1';
  }
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n/g, '\\n')
    .replace(/\r/g, '\\n')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

// RFC 5545 Section 3.1: fold lines longer than 75 octets with CRLF + single space
function foldIcsLine(line: string): string {
  const maxBytes = 75;
  if (line.length <= maxBytes) return line;
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const char of line) {
    const charBytes = new TextEncoder().encode(char).length;
    const limit = parts.length === 0 ? maxBytes : maxBytes - 1;
    if (currentBytes + charBytes > limit && current.length > 0) {
      parts.push(current);
      current = char;
      currentBytes = charBytes;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }
  if (current.length > 0) {
    parts.push(current);
  }
  return parts.join('\r\n ');
}

function formatUtcTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    date.getUTCFullYear().toString() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    'T' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z'
  );
}

function buildEventSummary(sub: SubscriptionItem, exchangeRate: number): string {
  const status = getEffectiveStatus(sub);
  const costCad = getCostInCad(sub, exchangeRate);
  const costText =
    sub.currency === 'USD'
      ? `${formatCurrency(sub.cost, 'USD')} (≈ ${formatCad(costCad)} CAD)`
      : `${formatCad(sub.cost)} CAD`;

  const prefix = status === 'trial' ? 'Trial Ends' : 'Renewal';
  return `${prefix}: ${sub.serviceName} (${costText})`;
}

function buildEventDescription(
  sub: SubscriptionItem,
  accountMap: Record<string, string>,
  budgetCategoryMap: Record<string, string>,
  exchangeRate: number
): string {
  const lines: string[] = [];
  const costCad = getCostInCad(sub, exchangeRate);
  const categoryLabel = getSubscriptionCategoryLabel(sub, budgetCategoryMap);
  const accountName = accountMap[sub.accountId] || 'Unassigned';

  lines.push(`Service: ${sub.serviceName}`);
  lines.push(`Billing Frequency: ${getFrequencyShortLabel(sub.billingFrequency)}`);
  if (sub.currency === 'USD') {
    lines.push(`Cost: ${formatCurrency(sub.cost, 'USD')} (≈ ${formatCad(costCad)} CAD)`);
  } else {
    lines.push(`Cost: ${formatCad(sub.cost)} CAD`);
  }
  lines.push(`Payment Account: ${accountName}`);
  if (categoryLabel !== 'Uncategorized') {
    lines.push(`Category: ${categoryLabel}`);
  }
  lines.push(`Auto-Renew: ${sub.autoRenew === false ? 'Manual renewal' : 'Enabled'}`);
  if (sub.status === 'trial') {
    lines.push('Status: Free Trial');
  }
  if (sub.manageUrl) {
    lines.push(`Manage / Cancel: ${sub.manageUrl}`);
  }
  if (sub.notes) {
    lines.push(`Notes: ${sub.notes}`);
  }

  return lines.join('\n');
}

export interface GenerateIcsOptions {
  subscriptions: SubscriptionItem[];
  accountMap: Record<string, string>;
  budgetCategoryMap: Record<string, string>;
  exchangeRate: number;
  reminderDaysMonthly?: number;
  reminderDaysIrregular?: number;
  calendarName?: string;
}

export function generateSubscriptionsIcs({
  subscriptions,
  accountMap,
  budgetCategoryMap,
  exchangeRate,
  reminderDaysMonthly = 1,
  reminderDaysIrregular = 7,
  calendarName = 'TaskTrack Subscriptions',
}: GenerateIcsOptions): string {
  const dtStamp = formatUtcTimestamp(new Date());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TaskTrack Budget//Subscriptions Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    'X-WR-CALDESC:Recurring subscription renewal dates synced from TaskTrack Budget',
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
    'X-PUBLISHED-TTL:PT12H',
  ];

  const billableSubs = subscriptions.filter(
    sub => isBillableSubscription(sub) && Boolean(sub.nextRenewalDate)
  );

  for (const sub of billableSubs) {
    const startDate = parseLocalDate(sub.nextRenewalDate);
    const endDate = addDays(startDate, 1);
    const dtStart = format(startDate, 'yyyyMMdd');
    const dtEnd = format(endDate, 'yyyyMMdd');
    const rrule = getRRuleForFrequency(sub.billingFrequency);
    const summary = buildEventSummary(sub, exchangeRate);
    const description = buildEventDescription(sub, accountMap, budgetCategoryMap, exchangeRate);
    const categoryLabel = getSubscriptionCategoryLabel(sub, budgetCategoryMap);

    const isIrregular = isNonMonthlyFrequency(sub.billingFrequency);
    const primaryReminderDays = isIrregular ? reminderDaysIrregular : reminderDaysMonthly;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:sub-${sub.id}@tasktrack-budget`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART;VALUE=DATE:${dtStart}`);
    lines.push(`DTEND;VALUE=DATE:${dtEnd}`);
    lines.push(`RRULE:${rrule}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
    if (categoryLabel !== 'Uncategorized') {
      lines.push(`CATEGORIES:${escapeIcsText(categoryLabel)}`);
    }
    if (sub.manageUrl) {
      lines.push(`URL:${sub.manageUrl}`);
    }
    lines.push('TRANSP:TRANSPARENT');
    lines.push('STATUS:CONFIRMED');

    if (primaryReminderDays > 0) {
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(`TRIGGER:-P${primaryReminderDays}D`);
      lines.push(`DESCRIPTION:${escapeIcsText(`${sub.serviceName} renews in ${primaryReminderDays} ${primaryReminderDays === 1 ? 'day' : 'days'}`)}`);
      lines.push('END:VALARM');
    }

    // Add a second 1-day reminder for irregular subscriptions when primary reminder is > 1 day
    if (isIrregular && primaryReminderDays > 1) {
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push('TRIGGER:-P1D');
      lines.push(`DESCRIPTION:${escapeIcsText(`${sub.serviceName} renews tomorrow`)}`);
      lines.push('END:VALARM');
    }

    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');

  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

export function buildGoogleCalendarUrl(
  sub: SubscriptionItem,
  accountMap: Record<string, string>,
  budgetCategoryMap: Record<string, string>,
  exchangeRate: number
): string {
  const startDate = parseLocalDate(sub.nextRenewalDate);
  const endDate = addDays(startDate, 1);
  const dates = `${format(startDate, 'yyyyMMdd')}/${format(endDate, 'yyyyMMdd')}`;
  const text = buildEventSummary(sub, exchangeRate);
  const details = buildEventDescription(sub, accountMap, budgetCategoryMap, exchangeRate);
  const recur = `RRULE:${getRRuleForFrequency(sub.billingFrequency)}`;

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text,
    dates,
    details,
    recur,
    trp: 'false',
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
