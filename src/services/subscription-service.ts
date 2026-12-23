'use server';

import { db } from '@/lib/firebase-admin';
import * as admin from 'firebase-admin';
import { format, addWeeks, addMonths, addYears } from 'date-fns';
import type {
  SubscriptionItem,
  SubscriptionSubItem,
  MonthlyBudgetItem,
  SubscriptionBillingFrequency,
  SavingsItem,
  SavingsRecurrence,
} from '@/types';
import * as SettingsService from '@/services/settings-service';
import * as SavingsService from '@/services/savings-service';

const SUBSCRIPTION_COLLECTION = 'subscriptions';
const MONTHLY_BUDGET_ITEMS_COLLECTION = 'monthly-budget-items';
const SAVINGS_COLLECTION = 'sinking-funds';
const ACCOUNTS_COLLECTION = 'transferees';

function parseLocalDate(dateStr: string): Date {
  if (!dateStr) return new Date();
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length === 3) {
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    return new Date(year, month, day);
  }
  return new Date(dateStr);
}

function getExchangeRate(item: Pick<SubscriptionItem, 'currency' | 'exchangeRateType'>, currentRate: number): number {
  if (item.currency !== 'USD') return 1;
  if (item.exchangeRateType === '5year') return 1.3344;
  if (item.exchangeRateType === '10year') return 1.3260;
  return currentRate || 1.35;
}

function getMonthlyCostFromAmount(cost: number, frequency: SubscriptionBillingFrequency): number {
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

function isBillableStatus(status?: string): boolean {
  return !status || status === 'active' || status === 'trial';
}

function getTaxMultiplier(item: Pick<SubscriptionItem, 'taxRate'>): number {
  return 1 + (item.taxRate || 0) / 100;
}

function getMonthlyCostCad(
  item: Pick<SubscriptionItem, 'cost' | 'taxRate' | 'billingFrequency' | 'currency' | 'exchangeRateType' | 'subItems'>,
  currentRate: number
): number {
  const rate = getExchangeRate(item, currentRate);
  const taxMultiplier = getTaxMultiplier(item);
  if (item.subItems && item.subItems.length > 0) {
    return item.subItems
      .filter(si => isBillableStatus(si.status))
      .reduce((sum, si) => sum + getMonthlyCostFromAmount(si.cost * taxMultiplier * rate, si.billingFrequency), 0);
  }
  return getMonthlyCostFromAmount(item.cost * taxMultiplier * rate, item.billingFrequency);
}

function advanceRenewalDate(dateStr: string, frequency: SubscriptionBillingFrequency): string {
  const base = parseLocalDate(dateStr);
  let nextDate: Date;
  switch (frequency) {
    case 'Weekly':
      nextDate = addWeeks(base, 1);
      break;
    case 'Bi-Weekly':
      nextDate = addWeeks(base, 2);
      break;
    case 'Monthly':
      nextDate = addMonths(base, 1);
      break;
    case 'Quarterly':
      nextDate = addMonths(base, 3);
      break;
    case 'Semi-Annually':
      nextDate = addMonths(base, 6);
      break;
    case 'Annually':
      nextDate = addYears(base, 1);
      break;
    case 'Bi-Annually':
      nextDate = addYears(base, 2);
      break;
    default:
      nextDate = addMonths(base, 1);
      break;
  }
  return format(nextDate, 'yyyy-MM-dd');
}

function stripUndefined<T extends Record<string, any>>(obj: T): Record<string, any> {
  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      if (Array.isArray(value)) {
        cleaned[key] = value.map(item =>
          item && typeof item === 'object' ? stripUndefined(item) : item
        );
      } else {
        cleaned[key] = value;
      }
    }
  }
  return cleaned;
}

function normalizeMultiItemSummary(data: Record<string, any>): Record<string, any> {
  if (!Array.isArray(data.subItems) || data.subItems.length === 0) {
    return data;
  }

  const subItems = data.subItems as SubscriptionSubItem[];
  const billable = subItems.filter(si => isBillableStatus(si.status));
  const pool = billable.length > 0 ? billable : subItems;

  const soonest = [...pool]
    .filter(si => Boolean(si.nextRenewalDate))
    .sort((a, b) => a.nextRenewalDate.localeCompare(b.nextRenewalDate))[0];

  const totalCycleCost = pool.reduce((sum, si) => sum + (Number(si.cost) || 0), 0);

  return {
    ...data,
    cost: Math.round(totalCycleCost * 100) / 100,
    nextRenewalDate: soonest?.nextRenewalDate || data.nextRenewalDate || format(new Date(), 'yyyy-MM-dd'),
    billingFrequency: soonest?.billingFrequency || data.billingFrequency || 'Annually',
  };
}

async function resolveAccountName(accountId?: string | null): Promise<string | null> {
  if (!accountId) return null;
  try {
    const snap = await db.collection(ACCOUNTS_COLLECTION).doc(accountId).get();
    if (!snap.exists) return null;
    const data = snap.data();
    return typeof data?.name === 'string' && data.name.trim() ? data.name.trim() : null;
  } catch {
    return null;
  }
}

function resolveSubscriptionPaymentDateForMonth(
  subscription: SubscriptionItem,
  targetMonth: string
): string | null {
  const rawDate = subscription.nextRenewalDate;
  if (!rawDate) return null;
  const dateOnly = rawDate.split('T')[0];
  const parts = dateOnly.split('-');
  if (parts.length !== 3) return null;

  if (subscription.billingFrequency === 'Monthly') {
    const dayNum = parseInt(parts[2], 10);
    const [yStr, mStr] = targetMonth.split('-');
    const year = parseInt(yStr, 10);
    const monthNum = parseInt(mStr, 10);
    if (!Number.isNaN(year) && !Number.isNaN(monthNum) && !Number.isNaN(dayNum)) {
      const maxDay = new Date(year, monthNum, 0).getDate();
      const clampedDay = Math.min(Math.max(1, dayNum), maxDay);
      return `${targetMonth}-${String(clampedDay).padStart(2, '0')}`;
    }
  }

  return dateOnly;
}

async function syncSubscriptionBudgetForMonth(
  month: string,
  subscription: SubscriptionItem | null,
  currentRate: number,
  paymentMethod: string | null,
  oldSubscriptionData?: SubscriptionItem
) {
  // Prevent Monthly Budget double-counting: if a subscription is linked to a Sinking Fund,
  // its monthly reserve is already included in the Sinking Funds budget category.
  const shouldIncludeInBudget =
    subscription !== null &&
    Boolean(subscription.budgetCategoryId) &&
    !subscription.sinkingFundId &&
    isBillableStatus(subscription.status);

  const oldCategoryId = oldSubscriptionData?.budgetCategoryId || null;
  const newCategoryId = shouldIncludeInBudget ? subscription!.budgetCategoryId || null : null;

  // 1. Remove from old category if removed, paused/cancelled, linked to sinking fund, or moved categories
  if (oldCategoryId && oldSubscriptionData && oldCategoryId !== newCategoryId) {
    const oldSnap = await db
      .collection(MONTHLY_BUDGET_ITEMS_COLLECTION)
      .where('month', '==', month)
      .where('categoryId', '==', oldCategoryId)
      .get();

    if (!oldSnap.empty) {
      const oldDoc = oldSnap.docs[0];
      const oldData = oldDoc.data() as MonthlyBudgetItem;
      const newBreakdown = (oldData.breakdown || []).filter(
        b => b.name !== oldSubscriptionData.serviceName
      );
      const newBudgeted = Math.round(
        newBreakdown.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100
      ) / 100;
      await oldDoc.ref.update({ breakdown: newBreakdown, budgeted: newBudgeted });
    }
  }

  // 2. Upsert into target category for this month
  if (shouldIncludeInBudget && subscription && newCategoryId) {
    const newMonthlyCost = Math.round(getMonthlyCostCad(subscription, currentRate) * 100) / 100;
    const newSubEntry: Record<string, any> = {
      name: subscription.serviceName,
      amount: newMonthlyCost,
      defaultAmount: newMonthlyCost,
      recurring: true,
      paymentMethod: paymentMethod || null,
      paymentDate: resolveSubscriptionPaymentDateForMonth(subscription, month),
    };

    const targetSnap = await db
      .collection(MONTHLY_BUDGET_ITEMS_COLLECTION)
      .where('month', '==', month)
      .where('categoryId', '==', newCategoryId)
      .get();

    if (targetSnap.empty) {
      await db.collection(MONTHLY_BUDGET_ITEMS_COLLECTION).add({
        categoryId: newCategoryId,
        month,
        budgeted: newMonthlyCost,
        breakdown: [newSubEntry],
      });
    } else {
      const budgetDoc = targetSnap.docs[0];
      const budgetData = budgetDoc.data() as MonthlyBudgetItem;
      const oldName = oldSubscriptionData?.serviceName;
      const existingBreakdown = (budgetData.breakdown || []).filter(
        b => b.name !== subscription.serviceName && (!oldName || b.name !== oldName)
      );
      const newBreakdown = [...existingBreakdown, newSubEntry];
      const newBudgeted = Math.round(
        newBreakdown.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100
      ) / 100;
      await budgetDoc.ref.update({ breakdown: newBreakdown, budgeted: newBudgeted });
    }
  }
}

async function syncSubscriptionToMonthlyBudgets(
  subscription: SubscriptionItem | null,
  oldSubscriptionData?: SubscriptionItem
) {
  const today = new Date();
  const months = [
    format(today, 'yyyy-MM'),
    format(addMonths(today, 1), 'yyyy-MM'),
  ];

  const [currentRate, paymentMethod] = await Promise.all([
    SettingsService.getExchangeRate(),
    subscription ? resolveAccountName(subscription.accountId) : Promise.resolve(null),
  ]);

  for (const month of months) {
    await syncSubscriptionBudgetForMonth(
      month,
      subscription,
      currentRate,
      paymentMethod,
      oldSubscriptionData
    );
    await SavingsService.syncWealthsimpleTransfer(month);
  }
}

export async function syncSubscriptionToBudget(subscriptionId: string): Promise<void> {
  const snap = await db.collection(SUBSCRIPTION_COLLECTION).doc(subscriptionId).get();
  if (!snap.exists) throw new Error('Subscription not found');
  const sub = { id: snap.id, ...snap.data() } as SubscriptionItem;
  await syncSubscriptionToMonthlyBudgets(sub, sub);
}

export async function getSubscriptions(accountId: string = 'all'): Promise<SubscriptionItem[]> {
  let query: admin.firestore.Query = db.collection(SUBSCRIPTION_COLLECTION);
  if (accountId && accountId !== 'all') {
    query = query.where('accountId', '==', accountId);
  }
  const querySnapshot = await query.get();
  const items = querySnapshot.docs.map(doc => {
    const data = doc.data();
    return {
      currency: 'CAD',
      status: 'active',
      autoRenew: true,
      ...data,
      id: doc.id,
    } as SubscriptionItem;
  });
  return items.sort((a, b) => a.serviceName.localeCompare(b.serviceName));
}

export async function addSubscription(itemData: Omit<SubscriptionItem, 'id'>): Promise<SubscriptionItem> {
  const newDocRef = db.collection(SUBSCRIPTION_COLLECTION).doc();
  const cleanedData = normalizeMultiItemSummary(
    stripUndefined({
      currency: 'CAD',
      status: 'active',
      autoRenew: true,
      ...itemData,
    })
  );
  await newDocRef.set(cleanedData);

  const newSubscription = { id: newDocRef.id, ...cleanedData } as SubscriptionItem;
  if (newSubscription.budgetCategoryId) {
    await syncSubscriptionToMonthlyBudgets(newSubscription);
  }

  const docSnap = await newDocRef.get();
  return { id: docSnap.id, ...(docSnap.data() as Omit<SubscriptionItem, 'id'>) };
}

export async function updateSubscription(id: string, itemData: Partial<Omit<SubscriptionItem, 'id'>>): Promise<void> {
  const cleanedPatch = normalizeMultiItemSummary(stripUndefined(itemData as Record<string, any>));
  const itemRef = db.collection(SUBSCRIPTION_COLLECTION).doc(id);
  const itemSnap = await itemRef.get();
  if (!itemSnap.exists) throw new Error('Subscription not found');

  const oldData = { id, ...itemSnap.data() } as SubscriptionItem;
  const newData = { ...oldData, ...cleanedPatch, id } as SubscriptionItem;

  await itemRef.update(cleanedPatch);

  if (newData.budgetCategoryId || oldData?.budgetCategoryId) {
    await syncSubscriptionToMonthlyBudgets(newData, oldData);
  }
}

export async function renewSubscription(
  id: string,
  subItemId?: string
): Promise<{ nextRenewalDate: string; subItemName?: string }> {
  const itemRef = db.collection(SUBSCRIPTION_COLLECTION).doc(id);
  const itemSnap = await itemRef.get();
  if (!itemSnap.exists) throw new Error('Subscription not found');

  const data = itemSnap.data() as SubscriptionItem;
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  if (subItemId && Array.isArray(data.subItems) && data.subItems.length > 0) {
    let advancedDate = todayStr;
    let subItemName: string | undefined;

    const updatedSubItems = data.subItems.map(si => {
      if (si.id !== subItemId) return si;
      subItemName = si.name;
      advancedDate = advanceRenewalDate(si.nextRenewalDate || todayStr, si.billingFrequency);
      return {
        ...si,
        nextRenewalDate: advancedDate,
        lastRenewedAt: todayStr,
      };
    });

    const normalized = normalizeMultiItemSummary({
      ...data,
      subItems: updatedSubItems,
    });

    await itemRef.update({
      subItems: updatedSubItems,
      nextRenewalDate: normalized.nextRenewalDate,
      lastRenewedAt: todayStr,
    });

    return { nextRenewalDate: advancedDate, subItemName };
  }

  const nextRenewalDate = advanceRenewalDate(data.nextRenewalDate || todayStr, data.billingFrequency);

  await itemRef.update({
    nextRenewalDate,
    lastRenewedAt: todayStr,
  });

  return { nextRenewalDate };
}

function mapFrequencyToRecurrence(freq: SubscriptionBillingFrequency): SavingsRecurrence {
  switch (freq) {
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

export async function syncLinkedSinkingFund(subscriptionId: string): Promise<{ synced: boolean; fundName?: string }> {
  const subSnap = await db.collection(SUBSCRIPTION_COLLECTION).doc(subscriptionId).get();
  if (!subSnap.exists) throw new Error('Subscription not found');
  const sub = { id: subSnap.id, ...subSnap.data() } as SubscriptionItem;

  if (!sub.sinkingFundId) {
    return { synced: false };
  }

  // Only auto-sync 1:1 linked funds (don't overwrite shared pool funds)
  const linkedSubsSnap = await db
    .collection(SUBSCRIPTION_COLLECTION)
    .where('sinkingFundId', '==', sub.sinkingFundId)
    .get();

  if (linkedSubsSnap.size > 1) {
    return { synced: false };
  }

  const fundRef = db.collection(SAVINGS_COLLECTION).doc(sub.sinkingFundId);
  const fundSnap = await fundRef.get();
  if (!fundSnap.exists) {
    return { synced: false };
  }

  const fund = fundSnap.data() as SavingsItem;
  const taxMult = getTaxMultiplier(sub);
  const isMulti = Array.isArray(sub.subItems) && sub.subItems.length > 0;
  const targetStatus = isBillableStatus(sub.status) ? 'active' : 'inactive';
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  if (isMulti) {
    const activeSubs = sub.subItems!.filter(si => isBillableStatus(si.status));
    const monthlyNative = activeSubs.reduce(
      (sum, si) => sum + getMonthlyCostFromAmount(si.cost * taxMult, si.billingFrequency),
      0
    );
    const annualNative = monthlyNative * 12;

    await fundRef.update({
      currency: sub.currency || 'CAD',
      exchangeRateType: sub.exchangeRateType || 'current',
      isCustomGoal: true,
      goal: Math.round(monthlyNative * 100) / 100,
      totalCost: Math.round(annualNative * 100) / 100,
      status: targetStatus,
      ...(targetStatus === 'active' && !fund.activatedAt ? { activatedAt: todayStr } : {}),
    });
  } else {
    const totalCostWithTax = Math.round(sub.cost * taxMult * 100) / 100;
    await fundRef.update({
      currency: sub.currency || 'CAD',
      exchangeRateType: sub.exchangeRateType || 'current',
      totalCost: totalCostWithTax,
      dueDate: sub.nextRenewalDate || null,
      recurrence: mapFrequencyToRecurrence(sub.billingFrequency),
      status: targetStatus,
      ...(targetStatus === 'active' && !fund.activatedAt ? { activatedAt: todayStr } : {}),
    });
  }

  await SavingsService.syncSinkingFundsBudget();
  return { synced: true, fundName: fund.name };
}

export async function renewSubscriptionWithSinkingFund(options: {
  subscriptionId: string;
  subItemId?: string;
  withdrawFromFund: boolean;
  advanceFundDueDate: boolean;
}): Promise<{ nextRenewalDate: string; subItemName?: string; withdrawnAmount?: number; fundName?: string }> {
  const { subscriptionId, subItemId, withdrawFromFund, advanceFundDueDate } = options;

  const subRef = db.collection(SUBSCRIPTION_COLLECTION).doc(subscriptionId);
  const subSnap = await subRef.get();
  if (!subSnap.exists) throw new Error('Subscription not found');
  const sub = { id: subSnap.id, ...subSnap.data() } as SubscriptionItem;

  // 1. Advance the subscription (or sub-item) renewal date
  const renewResult = await renewSubscription(subscriptionId, subItemId);

  if (!sub.sinkingFundId) {
    return renewResult;
  }

  const fundRef = db.collection(SAVINGS_COLLECTION).doc(sub.sinkingFundId);
  const fundSnap = await fundRef.get();
  if (!fundSnap.exists) {
    return renewResult;
  }
  const fund = { id: fundSnap.id, ...fundSnap.data() } as SavingsItem;

  const currentRate = await SettingsService.getExchangeRate();
  const taxMult = getTaxMultiplier(sub);
  const targetSubItem = subItemId ? sub.subItems?.find(si => si.id === subItemId) : undefined;
  const baseCost = targetSubItem ? targetSubItem.cost : sub.cost;
  const renewalCostSubCurrency = Math.round(baseCost * taxMult * 100) / 100;

  let withdrawnAmount: number | undefined;

  // 2. Optionally withdraw renewal cost from the linked Sinking Fund (converting currency if needed)
  if (withdrawFromFund && renewalCostSubCurrency > 0) {
    const subCurrency = sub.currency || 'CAD';
    const fundCurrency = fund.currency || 'CAD';
    let amountInFundCurrency = renewalCostSubCurrency;

    if (subCurrency !== fundCurrency) {
      const subRate = getExchangeRate(sub, currentRate);
      const fundRate =
        fundCurrency === 'USD'
          ? (fund.exchangeRateType === '5year' ? 1.3344 : fund.exchangeRateType === '10year' ? 1.3260 : currentRate)
          : 1;
      const cadAmount = subCurrency === 'USD' ? renewalCostSubCurrency * subRate : renewalCostSubCurrency;
      amountInFundCurrency = fundCurrency === 'USD' ? cadAmount / fundRate : cadAmount;
    }

    withdrawnAmount = Math.round(amountInFundCurrency * 100) / 100;
    const noteLabel = targetSubItem
      ? `Renewed subscription: ${sub.serviceName} — ${targetSubItem.name}`
      : `Renewed subscription: ${sub.serviceName}`;

    await SavingsService.withdrawFromSinkingFund(fund.id, withdrawnAmount, noteLabel);
  }

  // 3. Optionally advance linked 1:1 fund's due date & archive previous cycle
  if (advanceFundDueDate && !subItemId) {
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const previousCycles = Array.isArray(fund.previousCycles) ? [...fund.previousCycles] : [];
    if (fund.dueDate && fund.totalCost) {
      previousCycles.push({
        dueDate: fund.dueDate,
        totalCost: fund.totalCost,
        goal: fund.goal ?? null,
      });
    }
    await fundRef.update({
      dueDate: renewResult.nextRenewalDate,
      activatedAt: todayStr,
      previousCycles,
    });
    await SavingsService.syncSinkingFundsBudget();
  }

  return {
    ...renewResult,
    withdrawnAmount,
    fundName: fund.name,
  };
}

export async function deleteSubscription(id: string): Promise<void> {
  const itemRef = db.collection(SUBSCRIPTION_COLLECTION).doc(id);
  const itemSnap = await itemRef.get();
  if (!itemSnap.exists) throw new Error('Subscription not found');
  const subscriptionToDelete = { id, ...itemSnap.data() } as SubscriptionItem;

  await itemRef.delete();

  if (subscriptionToDelete.budgetCategoryId) {
    await syncSubscriptionToMonthlyBudgets(null, subscriptionToDelete);
  }
}
