import {
  addMonths,
  addYears,
  differenceInCalendarDays,
  format,
  startOfDay,
} from 'date-fns';
import type {
  SavingsItem,
  SavingsRecurrence,
  SubscriptionItem,
} from '@/types';
import {
  applyTax,
  getEffectiveStatus,
  getNextRenewalDateForSubscription,
  hasSubItems,
  isBillableSubscription,
} from '@/app/subscriptions/lib/subscription-utils';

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

export function advanceDateByRecurrence(
  dateStr: string,
  recurrence?: SavingsRecurrence | null,
  primaryPaymentMonth?: number | null,
  secondaryPaymentMonth?: number | null
): string {
  const base = parseLocalDate(dateStr);
  let next: Date;

  switch (recurrence) {
    case 'Quarterly':
      next = addMonths(base, 3);
      break;
    case 'Semi-Annually':
      next = addMonths(base, 6);
      break;
    case 'Semi-Annually (Custom)': {
      const m1 = typeof primaryPaymentMonth === 'number' ? primaryPaymentMonth : base.getMonth();
      const m2 = typeof secondaryPaymentMonth === 'number' ? secondaryPaymentMonth : (m1 + 6) % 12;
      const currentMonth = base.getMonth();
      const targetMonth = currentMonth === m1 ? m2 : m1;
      const nextYear = targetMonth <= currentMonth ? base.getFullYear() + 1 : base.getFullYear();
      next = new Date(nextYear, targetMonth, Math.min(base.getDate(), 28));
      break;
    }
    case 'Bi-Annually':
      next = addYears(base, 2);
      break;
    case 'Annually':
    default:
      next = addYears(base, 1);
      break;
  }

  return format(next, 'yyyy-MM-dd');
}

export type FundingHealthStatus =
  | 'funded'
  | 'on-track'
  | 'behind'
  | 'overdue'
  | 'inactive'
  | 'ongoing';

export interface FundingHealth {
  status: FundingHealthStatus;
  label: string;
  expectedAmount: number;
  shortfall: number;
  daysUntilDue: number | null;
}

function getRecurrenceCycleMonths(recurrence?: SavingsRecurrence | null): number | null {
  switch (recurrence) {
    case 'Quarterly':
      return 3;
    case 'Semi-Annually':
    case 'Semi-Annually (Custom)':
      return 6;
    case 'Annually':
      return 12;
    case 'Bi-Annually':
      return 24;
    default:
      return null;
  }
}

export function getFundingHealth(
  item: Pick<
    SavingsItem,
    'amount' | 'totalCost' | 'dueDate' | 'recurrence' | 'activatedAt' | 'status'
  >,
  referenceDate: Date = new Date()
): FundingHealth {
  if (item.status === 'inactive') {
    return {
      status: 'inactive',
      label: 'Inactive',
      expectedAmount: 0,
      shortfall: 0,
      daysUntilDue: null,
    };
  }

  const totalCost = item.totalCost || 0;
  const saved = item.amount || 0;

  if (totalCost <= 0) {
    return {
      status: 'ongoing',
      label: 'Ongoing',
      expectedAmount: 0,
      shortfall: 0,
      daysUntilDue: item.dueDate
        ? differenceInCalendarDays(parseLocalDate(item.dueDate), startOfDay(referenceDate))
        : null,
    };
  }

  const daysUntilDue = item.dueDate
    ? differenceInCalendarDays(parseLocalDate(item.dueDate), startOfDay(referenceDate))
    : null;

  if (saved >= totalCost - 0.01) {
    return {
      status: 'funded',
      label: 'Funded',
      expectedAmount: totalCost,
      shortfall: 0,
      daysUntilDue,
    };
  }

  if (daysUntilDue !== null && daysUntilDue < 0) {
    const shortfall = Math.max(0, totalCost - saved);
    return {
      status: 'overdue',
      label: `Overdue · Short`,
      expectedAmount: totalCost,
      shortfall,
      daysUntilDue,
    };
  }

  if (item.dueDate) {
    const dueDate = parseLocalDate(item.dueDate);
    const monthsUntilDue =
      (dueDate.getFullYear() - referenceDate.getFullYear()) * 12 +
      (dueDate.getMonth() - referenceDate.getMonth());

    if (monthsUntilDue <= 0) {
      const shortfall = Math.max(0, totalCost - saved);
      return {
        status: 'behind',
        label: 'Due this month',
        expectedAmount: totalCost,
        shortfall,
        daysUntilDue,
      };
    }

    let totalCycleMonths = getRecurrenceCycleMonths(item.recurrence);
    if (item.activatedAt) {
      const start = parseLocalDate(item.activatedAt);
      const startMonthOffset = start.getDate() > 1 ? 1 : 0;
      const span =
        (dueDate.getFullYear() - start.getFullYear()) * 12 +
        (dueDate.getMonth() - (start.getMonth() + startMonthOffset));
      if (span > 0) {
        totalCycleMonths = span;
      }
    }

    if (totalCycleMonths && totalCycleMonths > 0) {
      // Target is to be 100% funded at the start of the due month
      const monthsElapsed = Math.max(0, totalCycleMonths - monthsUntilDue);
      const expectedRatio = Math.min(1, monthsElapsed / totalCycleMonths);
      const expectedAmount = totalCost * expectedRatio;
      const shortfall = Math.max(0, expectedAmount - saved);

      // Allow a small tolerance ($1 or 2%) before flagging as behind
      if (shortfall > Math.max(1, totalCost * 0.02)) {
        return {
          status: 'behind',
          label: 'Behind',
          expectedAmount,
          shortfall,
          daysUntilDue,
        };
      }

      return {
        status: 'on-track',
        label: 'On Track',
        expectedAmount,
        shortfall: 0,
        daysUntilDue,
      };
    }
  }

  return {
    status: 'on-track',
    label: 'In Progress',
    expectedAmount: 0,
    shortfall: 0,
    daysUntilDue,
  };
}

export interface SubscriptionFundDrift {
  isDrifted: boolean;
  reasons: string[];
}

export function detectSubscriptionFundDrift(
  sub: SubscriptionItem,
  fund: SavingsItem | undefined,
  linkedSubscriptionsCount: number
): SubscriptionFundDrift {
  if (!fund || linkedSubscriptionsCount !== 1 || hasSubItems(sub)) {
    return { isDrifted: false, reasons: [] };
  }

  const reasons: string[] = [];
  const expectedCost = applyTax(sub.cost, sub.taxRate);
  const expectedCurrency = sub.currency || 'CAD';
  const expectedDueDate = getNextRenewalDateForSubscription(sub);
  const expectedFundStatus = isBillableSubscription(sub) ? 'active' : 'inactive';

  if (Math.abs((fund.totalCost || 0) - expectedCost) > 0.02) {
    reasons.push(`Goal ${fund.totalCost || 0} ≠ Sub ${expectedCost.toFixed(2)}`);
  }

  if ((fund.currency || 'CAD') !== expectedCurrency) {
    reasons.push(`Currency ${fund.currency || 'CAD'} ≠ ${expectedCurrency}`);
  }

  const fundDueDate = fund.dueDate ? fund.dueDate.split('T')[0] : '';
  if (expectedDueDate && fundDueDate !== expectedDueDate) {
    reasons.push(`Due date ${fundDueDate || 'none'} ≠ ${expectedDueDate}`);
  }

  const fundStatus = fund.status || 'active';
  if (fundStatus !== expectedFundStatus) {
    const subStatus = getEffectiveStatus(sub);
    reasons.push(`Fund ${fundStatus} while sub is ${subStatus}`);
  }

  return {
    isDrifted: reasons.length > 0,
    reasons,
  };
}
