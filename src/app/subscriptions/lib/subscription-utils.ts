import {
  format,
  addWeeks,
  addMonths,
  addYears,
  differenceInCalendarDays,
  startOfDay,
  startOfMonth,
  endOfMonth,
  isBefore,
  isAfter,
} from 'date-fns';
import type {
  SubscriptionItem,
  SubscriptionBillingFrequency,
  SubscriptionStatus,
  SavingsRecurrence,
} from '@/types';

export const BILLING_FREQUENCIES: {
  value: SubscriptionBillingFrequency;
  label: string;
  shortLabel: string;
  isNonMonthly: boolean;
}[] = [
  { value: 'Weekly', label: 'Weekly', shortLabel: 'Weekly', isNonMonthly: false },
  { value: 'Bi-Weekly', label: 'Bi-Weekly (Every 2 Weeks)', shortLabel: 'Bi-Weekly', isNonMonthly: false },
  { value: 'Monthly', label: 'Monthly', shortLabel: 'Monthly', isNonMonthly: false },
  { value: 'Quarterly', label: 'Quarterly (Every 3 Months)', shortLabel: 'Quarterly', isNonMonthly: true },
  { value: 'Semi-Annually', label: 'Semi-Annually (Every 6 Months)', shortLabel: 'Semi-Annual', isNonMonthly: true },
  { value: 'Annually', label: 'Annually (Yearly)', shortLabel: 'Annual', isNonMonthly: true },
  { value: 'Bi-Annually', label: 'Every 2 Years (Bi-Annual)', shortLabel: 'Every 2 Yrs', isNonMonthly: true },
];

export const SUBSCRIPTION_STATUSES: {
  value: SubscriptionStatus;
  label: string;
}[] = [
  { value: 'active', label: 'Active' },
  { value: 'trial', label: 'Free Trial' },
  { value: 'paused', label: 'Paused' },
  { value: 'cancelled', label: 'Cancelled' },
];

export const SUBSCRIPTION_CATEGORY_PRESETS: string[] = [
  'Streaming & Media',
  'Software & Apps',
  'Cloud & AI',
  'Memberships',
  'Music & Audio',
  'News & Reading',
  'Gaming',
  'Fitness & Health',
  'Home & Utilities',
  'Finance & Security',
  'Work & Productivity',
  'Other',
];

export function getSubscriptionCategoryLabel(
  item: Pick<SubscriptionItem, 'category' | 'budgetCategoryId'>,
  budgetCategoryMap: Record<string, string>
): string {
  const custom = item.category?.trim();
  if (custom) return custom;
  if (item.budgetCategoryId && budgetCategoryMap[item.budgetCategoryId]) {
    return budgetCategoryMap[item.budgetCategoryId];
  }
  return 'Uncategorized';
}

export function parseLocalDate(dateStr?: string | null): Date {
  if (!dateStr) return startOfDay(new Date());
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length === 3) {
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    return new Date(year, month, day);
  }
  return startOfDay(new Date(dateStr));
}

export function formatLocalDate(date: Date): string {
  return format(date, 'yyyy-MM-dd');
}

export function getEffectiveStatus(item: Pick<SubscriptionItem, 'status'>): SubscriptionStatus {
  return item.status || 'active';
}

export function isBillableSubscription(item: Pick<SubscriptionItem, 'status'>): boolean {
  const status = getEffectiveStatus(item);
  return status === 'active' || status === 'trial';
}

export function isNonMonthlyFrequency(frequency: SubscriptionBillingFrequency): boolean {
  return (
    frequency === 'Quarterly' ||
    frequency === 'Semi-Annually' ||
    frequency === 'Annually' ||
    frequency === 'Bi-Annually'
  );
}

export function getSubscriptionExchangeRate(
  item: Pick<SubscriptionItem, 'currency' | 'exchangeRateType'>,
  currentRate: number | null
): number {
  if (item.currency !== 'USD') return 1;
  if (item.exchangeRateType === '5year') return 1.3344;
  if (item.exchangeRateType === '10year') return 1.3260;
  return currentRate || 1.35;
}

export function getCostInCad(
  item: Pick<SubscriptionItem, 'cost' | 'currency' | 'exchangeRateType'>,
  currentRate: number | null
): number {
  return item.cost * getSubscriptionExchangeRate(item, currentRate);
}

export function getMonthlyCostFromAmount(cost: number, frequency: SubscriptionBillingFrequency): number {
  switch (frequency) {
    case 'Weekly':
      return (cost * 52) / 12;
    case 'Bi-Weekly':
      return (cost * 26) / 12;
    case 'Monthly':
      return cost;
    case 'Quarterly':
      return cost / 3;
    case 'Semi-Annually':
      return cost / 6;
    case 'Annually':
      return cost / 12;
    case 'Bi-Annually':
      return cost / 24;
    default:
      return cost;
  }
}

export function getAnnualCostFromAmount(cost: number, frequency: SubscriptionBillingFrequency): number {
  switch (frequency) {
    case 'Weekly':
      return cost * 52;
    case 'Bi-Weekly':
      return cost * 26;
    case 'Monthly':
      return cost * 12;
    case 'Quarterly':
      return cost * 4;
    case 'Semi-Annually':
      return cost * 2;
    case 'Annually':
      return cost;
    case 'Bi-Annually':
      return cost / 2;
    default:
      return cost * 12;
  }
}

export function getMonthlyCostCad(
  item: Pick<SubscriptionItem, 'cost' | 'billingFrequency' | 'currency' | 'exchangeRateType'>,
  currentRate: number | null
): number {
  return getMonthlyCostFromAmount(getCostInCad(item, currentRate), item.billingFrequency);
}

export function getAnnualCostCad(
  item: Pick<SubscriptionItem, 'cost' | 'billingFrequency' | 'currency' | 'exchangeRateType'>,
  currentRate: number | null
): number {
  return getAnnualCostFromAmount(getCostInCad(item, currentRate), item.billingFrequency);
}

export function advanceDateByFrequency(date: Date, frequency: SubscriptionBillingFrequency): Date {
  switch (frequency) {
    case 'Weekly':
      return addWeeks(date, 1);
    case 'Bi-Weekly':
      return addWeeks(date, 2);
    case 'Monthly':
      return addMonths(date, 1);
    case 'Quarterly':
      return addMonths(date, 3);
    case 'Semi-Annually':
      return addMonths(date, 6);
    case 'Annually':
      return addYears(date, 1);
    case 'Bi-Annually':
      return addYears(date, 2);
    default:
      return addMonths(date, 1);
  }
}

export function advanceRenewalDateString(dateStr: string, frequency: SubscriptionBillingFrequency): string {
  return formatLocalDate(advanceDateByFrequency(parseLocalDate(dateStr), frequency));
}

export function getDaysUntilRenewal(dateStr?: string | null, referenceDate?: Date): number | null {
  if (!dateStr) return null;
  const today = startOfDay(referenceDate ?? new Date());
  const renewalDate = parseLocalDate(dateStr);
  return differenceInCalendarDays(renewalDate, today);
}

export function getMonthsUntilRenewal(dateStr?: string | null, referenceDate?: Date): number {
  if (!dateStr) return 0;
  const today = referenceDate ?? new Date();
  const renewal = parseLocalDate(dateStr);
  return Math.max(
    0,
    (renewal.getFullYear() - today.getFullYear()) * 12 + (renewal.getMonth() - today.getMonth())
  );
}

export function mapFrequencyToSavingsRecurrence(frequency: SubscriptionBillingFrequency): SavingsRecurrence {
  switch (frequency) {
    case 'Quarterly':
      return 'Quarterly';
    case 'Semi-Annually':
      return 'Semi-Annually';
    case 'Annually':
      return 'Annually';
    case 'Bi-Annually':
      return 'Bi-Annually';
    default:
      return 'None';
  }
}

export function formatCurrency(amount: number, currency: 'CAD' | 'USD' = 'CAD'): string {
  const formatted = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency === 'USD' ? 'USD' : 'CAD',
    currencyDisplay: 'narrowSymbol',
  }).format(amount);
  return currency === 'USD' ? `${formatted} USD` : formatted;
}

export function formatCad(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'CAD',
    currencyDisplay: 'narrowSymbol',
  }).format(amount);
}

export interface MonthlyRenewalOccurrence {
  date: string; // yyyy-MM-dd
  monthKey: string; // yyyy-MM
  amountCad: number;
  nativeAmount: number;
  currency: 'CAD' | 'USD';
  subscription: SubscriptionItem;
}

export interface TwelveMonthBucket {
  monthKey: string; // yyyy-MM
  monthLabel: string; // e.g. 'Dec'
  fullLabel: string; // e.g. 'December 2026'
  monthlyTotalCad: number;
  irregularTotalCad: number;
  totalCad: number;
  occurrences: MonthlyRenewalOccurrence[];
}

export function buildTwelveMonthProjection(
  subscriptions: SubscriptionItem[],
  currentRate: number | null,
  referenceDate: Date = new Date()
): TwelveMonthBucket[] {
  const startMonth = startOfMonth(referenceDate);
  const windowEnd = endOfMonth(addMonths(startMonth, 11));

  const buckets: TwelveMonthBucket[] = [];
  const bucketMap = new Map<string, TwelveMonthBucket>();

  for (let i = 0; i < 12; i++) {
    const monthDate = addMonths(startMonth, i);
    const monthKey = format(monthDate, 'yyyy-MM');
    const bucket: TwelveMonthBucket = {
      monthKey,
      monthLabel: format(monthDate, 'MMM'),
      fullLabel: format(monthDate, 'MMMM yyyy'),
      monthlyTotalCad: 0,
      irregularTotalCad: 0,
      totalCad: 0,
      occurrences: [],
    };
    buckets.push(bucket);
    bucketMap.set(monthKey, bucket);
  }

  for (const sub of subscriptions) {
    if (!isBillableSubscription(sub) || !sub.nextRenewalDate) continue;

    let cursor = parseLocalDate(sub.nextRenewalDate);
    let safety = 0;

    // Fast-forward past dates into the 12-month window
    while (isBefore(cursor, startMonth) && safety < 200) {
      cursor = advanceDateByFrequency(cursor, sub.billingFrequency);
      safety++;
    }

    const amountCad = getCostInCad(sub, currentRate);
    const isIrregular = isNonMonthlyFrequency(sub.billingFrequency);

    while (!isAfter(cursor, windowEnd) && safety < 400) {
      const monthKey = format(cursor, 'yyyy-MM');
      const bucket = bucketMap.get(monthKey);
      if (bucket) {
        bucket.occurrences.push({
          date: formatLocalDate(cursor),
          monthKey,
          amountCad,
          nativeAmount: sub.cost,
          currency: sub.currency || 'CAD',
          subscription: sub,
        });
        if (isIrregular) {
          bucket.irregularTotalCad += amountCad;
        } else {
          bucket.monthlyTotalCad += amountCad;
        }
        bucket.totalCad += amountCad;
      }
      cursor = advanceDateByFrequency(cursor, sub.billingFrequency);
      safety++;
    }
  }

  for (const bucket of buckets) {
    bucket.occurrences.sort((a, b) => a.date.localeCompare(b.date));
    bucket.monthlyTotalCad = Math.round(bucket.monthlyTotalCad * 100) / 100;
    bucket.irregularTotalCad = Math.round(bucket.irregularTotalCad * 100) / 100;
    bucket.totalCad = Math.round(bucket.totalCad * 100) / 100;
  }

  return buckets;
}

export function getFrequencyShortLabel(frequency: SubscriptionBillingFrequency): string {
  return BILLING_FREQUENCIES.find(f => f.value === frequency)?.shortLabel || frequency;
}
