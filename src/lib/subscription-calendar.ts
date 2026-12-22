import { addDays, format } from 'date-fns';
import type {
  SubscriptionBillingFrequency,
  SubscriptionItem,
  SubscriptionSubItem,
} from '@/types';
import {
  applyTax,
  formatCad,
  formatCurrency,
  getCostInCad,
  getEffectiveStatus,
  getFrequencyShortLabel,
  getRenewalUnits,
  getSubItemCostCad,
  getSubscriptionCategoryLabel,
  isNonMonthlyFrequency,
  parseLocalDate,
  type EffectiveRenewalUnit,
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

function buildUnitSummary(unit: EffectiveRenewalUnit): string {
  const costText =
    unit.currency === 'USD'
      ? `${formatCurrency(unit.cost, 'USD')} (≈ ${formatCad(unit.costCad)} CAD)`
      : `${formatCad(unit.cost)} CAD`;

  const prefix = unit.status === 'trial' ? 'Trial Ends' : 'Renewal';
  return `${prefix}: ${unit.displayName} (${costText})`;
}

function buildUnitDescription(
  unit: EffectiveRenewalUnit,
  accountMap: Record<string, string>,
  budgetCategoryMap: Record<string, string>
): string {
  const lines: string[] = [];
  const sub = unit.parent;
  const categoryLabel = getSubscriptionCategoryLabel(sub, budgetCategoryMap);
  const accountName = accountMap[sub.accountId] || 'Unassigned';

  lines.push(`Biller: ${sub.serviceName}`);
  if (unit.subItem) {
    lines.push(`Item: ${unit.subItem.name}`);
  }
  lines.push(`Billing Frequency: ${getFrequencyShortLabel(unit.billingFrequency)}`);
  if (unit.currency === 'USD') {
    lines.push(`Cost: ${formatCurrency(unit.cost, 'USD')} (≈ ${formatCad(unit.costCad)} CAD)`);
  } else {
    lines.push(`Cost: ${formatCad(unit.cost)} CAD`);
  }
  lines.push(`Payment Account: ${accountName}`);
  if (categoryLabel !== 'Uncategorized') {
    lines.push(`Category: ${categoryLabel}`);
  }
  lines.push(`Auto-Renew: ${unit.autoRenew === false ? 'Manual renewal' : 'Enabled'}`);
  if (unit.status === 'trial') {
    lines.push('Status: Free Trial');
  }
  if (sub.manageUrl) {
    lines.push(`Manage / Cancel: ${sub.manageUrl}`);
  }
  if (unit.notes) {
    lines.push(`Notes: ${unit.notes}`);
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

  for (const sub of subscriptions) {
    const units = getRenewalUnits(sub, exchangeRate, true);

    for (const unit of units) {
      if (!unit.nextRenewalDate) continue;

      const startDate = parseLocalDate(unit.nextRenewalDate);
      const endDate = addDays(startDate, 1);
      const dtStart = format(startDate, 'yyyyMMdd');
      const dtEnd = format(endDate, 'yyyyMMdd');
      const rrule = getRRuleForFrequency(unit.billingFrequency);
      const summary = buildUnitSummary(unit);
      const description = buildUnitDescription(unit, accountMap, budgetCategoryMap);
      const categoryLabel = getSubscriptionCategoryLabel(sub, budgetCategoryMap);

      const isIrregular = isNonMonthlyFrequency(unit.billingFrequency);
      const primaryReminderDays = isIrregular ? reminderDaysIrregular : reminderDaysMonthly;
      const uid = unit.subItem
        ? `sub-${sub.id}-${unit.subItem.id}@tasktrack-budget`
        : `sub-${sub.id}@tasktrack-budget`;

      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${uid}`);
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
        lines.push(`DESCRIPTION:${escapeIcsText(`${unit.displayName} renews in ${primaryReminderDays} ${primaryReminderDays === 1 ? 'day' : 'days'}`)}`);
        lines.push('END:VALARM');
      }

      if (isIrregular && primaryReminderDays > 1) {
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push('TRIGGER:-P1D');
        lines.push(`DESCRIPTION:${escapeIcsText(`${unit.displayName} renews tomorrow`)}`);
        lines.push('END:VALARM');
      }

      lines.push('END:VEVENT');
    }
  }

  lines.push('END:VCALENDAR');

  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

export function buildGoogleCalendarUrl(
  sub: SubscriptionItem,
  accountMap: Record<string, string>,
  budgetCategoryMap: Record<string, string>,
  exchangeRate: number,
  subItem?: SubscriptionSubItem
): string {
  const unit: EffectiveRenewalUnit = subItem
    ? {
        unitId: `${sub.id}:${subItem.id}`,
        parent: sub,
        subItem,
        displayName: `${sub.serviceName} — ${subItem.name}`,
        cost: applyTax(subItem.cost, sub.taxRate),
        costCad: getSubItemCostCad(sub, subItem, exchangeRate),
        currency: sub.currency || 'CAD',
        billingFrequency: subItem.billingFrequency,
        nextRenewalDate: subItem.nextRenewalDate,
        status: getEffectiveStatus(subItem),
        autoRenew: subItem.autoRenew ?? sub.autoRenew ?? true,
        notes: subItem.notes || sub.notes,
      }
    : {
        unitId: sub.id,
        parent: sub,
        displayName: sub.serviceName,
        cost: applyTax(sub.cost, sub.taxRate),
        costCad: getCostInCad(sub, exchangeRate),
        currency: sub.currency || 'CAD',
        billingFrequency: sub.billingFrequency,
        nextRenewalDate: sub.nextRenewalDate,
        status: getEffectiveStatus(sub),
        autoRenew: sub.autoRenew ?? true,
        notes: sub.notes,
      };

  const startDate = parseLocalDate(unit.nextRenewalDate);
  const endDate = addDays(startDate, 1);
  const dates = `${format(startDate, 'yyyyMMdd')}/${format(endDate, 'yyyyMMdd')}`;
  const text = buildUnitSummary(unit);
  const details = buildUnitDescription(unit, accountMap, budgetCategoryMap);
  const recur = `RRULE:${getRRuleForFrequency(unit.billingFrequency)}`;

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
