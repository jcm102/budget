'use server';

import { db } from '@/lib/firebase-admin';
import * as admin from 'firebase-admin';
import { format, addWeeks, addMonths, addYears } from 'date-fns';
import type {
  SubscriptionItem,
  SubscriptionSubItem,
  MonthlyBudgetItem,
  SubscriptionBillingFrequency,
} from '@/types';
import * as SettingsService from '@/services/settings-service';

const SUBSCRIPTION_COLLECTION = 'subscriptions';
const MONTHLY_BUDGET_ITEMS_COLLECTION = 'monthly-budget-items';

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

async function updateMonthlyBudget(
  transaction: admin.firestore.Transaction,
  budgetItemsSnapshot: admin.firestore.QuerySnapshot | null,
  oldBudgetItemsSnapshot: admin.firestore.QuerySnapshot | null,
  subscription: SubscriptionItem | null,
  currentRate: number,
  oldSubscriptionData?: SubscriptionItem
) {
  const currentMonth = format(new Date(), 'yyyy-MM');
  const shouldIncludeInBudget =
    subscription !== null &&
    Boolean(subscription.budgetCategoryId) &&
    isBillableStatus(subscription.status);

  const sameBudgetDoc =
    oldBudgetItemsSnapshot &&
    budgetItemsSnapshot &&
    !oldBudgetItemsSnapshot.empty &&
    !budgetItemsSnapshot.empty &&
    oldBudgetItemsSnapshot.docs[0].id === budgetItemsSnapshot.docs[0].id;

  if (oldBudgetItemsSnapshot && !oldBudgetItemsSnapshot.empty && oldSubscriptionData && (!sameBudgetDoc || !shouldIncludeInBudget)) {
    const oldBudgetDoc = oldBudgetItemsSnapshot.docs[0];
    const oldBudgetData = oldBudgetDoc.data() as MonthlyBudgetItem;
    const newBreakdown = oldBudgetData.breakdown?.filter(b => b.name !== oldSubscriptionData.serviceName) || [];
    const newBudgeted = newBreakdown.reduce((sum, item) => sum + item.amount, 0);
    transaction.update(oldBudgetDoc.ref, { breakdown: newBreakdown, budgeted: newBudgeted });
  }

  if (shouldIncludeInBudget && subscription && subscription.budgetCategoryId && budgetItemsSnapshot) {
    const newMonthlyCost = Math.round(getMonthlyCostCad(subscription, currentRate) * 100) / 100;
    if (budgetItemsSnapshot.empty) {
      const newBudgetItemRef = db.collection(MONTHLY_BUDGET_ITEMS_COLLECTION).doc();
      transaction.set(newBudgetItemRef, {
        categoryId: subscription.budgetCategoryId,
        month: currentMonth,
        budgeted: newMonthlyCost,
        breakdown: [{ name: subscription.serviceName, amount: newMonthlyCost }],
      });
    } else {
      const budgetDoc = budgetItemsSnapshot.docs[0];
      const budgetData = budgetDoc.data() as MonthlyBudgetItem;
      const nameToFilter = oldSubscriptionData ? oldSubscriptionData.serviceName : subscription.serviceName;
      const existingBreakdown = budgetData.breakdown?.filter(
        b => b.name !== nameToFilter && b.name !== subscription.serviceName
      ) || [];
      const newBreakdown = [...existingBreakdown, { name: subscription.serviceName, amount: newMonthlyCost }];
      const newBudgeted = newBreakdown.reduce((sum, item) => sum + item.amount, 0);
      transaction.update(budgetDoc.ref, { breakdown: newBreakdown, budgeted: newBudgeted });
    }
  }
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
  const newSubscription = { id: newDocRef.id, ...cleanedData } as SubscriptionItem;
  const currentMonth = format(new Date(), 'yyyy-MM');
  const currentRate = await SettingsService.getExchangeRate();

  await db.runTransaction(async (transaction) => {
    let budgetItemsSnapshot: FirebaseFirestore.QuerySnapshot | null = null;
    if (newSubscription.budgetCategoryId && isBillableStatus(newSubscription.status)) {
      budgetItemsSnapshot = await db.collection(MONTHLY_BUDGET_ITEMS_COLLECTION)
        .where('month', '==', currentMonth)
        .where('categoryId', '==', newSubscription.budgetCategoryId)
        .get();
    }
    transaction.set(newDocRef, cleanedData);
    if (newSubscription.budgetCategoryId && isBillableStatus(newSubscription.status)) {
      await updateMonthlyBudget(transaction, budgetItemsSnapshot, null, newSubscription, currentRate);
    }
  });

  const docSnap = await newDocRef.get();
  return { id: docSnap.id, ...(docSnap.data() as Omit<SubscriptionItem, 'id'>) };
}

export async function updateSubscription(id: string, itemData: Partial<Omit<SubscriptionItem, 'id'>>): Promise<void> {
  const currentMonth = format(new Date(), 'yyyy-MM');
  const currentRate = await SettingsService.getExchangeRate();
  const cleanedPatch = normalizeMultiItemSummary(stripUndefined(itemData as Record<string, any>));

  await db.runTransaction(async (transaction) => {
    const itemRef = db.collection(SUBSCRIPTION_COLLECTION).doc(id);
    const itemSnap = await transaction.get(itemRef);
    if (!itemSnap.exists) throw new Error('Subscription not found');
    const oldData = { id, ...itemSnap.data() } as SubscriptionItem;
    const newData = { ...oldData, ...cleanedPatch, id } as SubscriptionItem;

    let budgetItemsSnapshot: FirebaseFirestore.QuerySnapshot | null = null;
    if (newData.budgetCategoryId) {
      budgetItemsSnapshot = await db.collection(MONTHLY_BUDGET_ITEMS_COLLECTION)
        .where('month', '==', currentMonth)
        .where('categoryId', '==', newData.budgetCategoryId)
        .get();
    }

    let oldBudgetItemsSnapshot: FirebaseFirestore.QuerySnapshot | null = null;
    if (oldData?.budgetCategoryId && oldData.budgetCategoryId !== newData.budgetCategoryId) {
      oldBudgetItemsSnapshot = await db.collection(MONTHLY_BUDGET_ITEMS_COLLECTION)
        .where('month', '==', currentMonth)
        .where('categoryId', '==', oldData.budgetCategoryId)
        .get();
    } else if (oldData?.budgetCategoryId && oldData.budgetCategoryId === newData.budgetCategoryId) {
      oldBudgetItemsSnapshot = budgetItemsSnapshot;
    }

    transaction.update(itemRef, cleanedPatch);
    if (newData.budgetCategoryId || oldData?.budgetCategoryId) {
      await updateMonthlyBudget(transaction, budgetItemsSnapshot, oldBudgetItemsSnapshot, newData, currentRate, oldData);
    }
  });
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

export async function deleteSubscription(id: string): Promise<void> {
  const currentMonth = format(new Date(), 'yyyy-MM');
  const currentRate = await SettingsService.getExchangeRate();

  await db.runTransaction(async (transaction) => {
    const itemRef = db.collection(SUBSCRIPTION_COLLECTION).doc(id);
    const itemSnap = await transaction.get(itemRef);
    if (!itemSnap.exists) throw new Error('Subscription not found');
    const subscriptionToDelete = { id, ...itemSnap.data() } as SubscriptionItem;

    let oldBudgetItemsSnapshot: FirebaseFirestore.QuerySnapshot | null = null;
    if (subscriptionToDelete.budgetCategoryId) {
      oldBudgetItemsSnapshot = await db.collection(MONTHLY_BUDGET_ITEMS_COLLECTION)
        .where('month', '==', currentMonth)
        .where('categoryId', '==', subscriptionToDelete.budgetCategoryId)
        .get();
    }

    transaction.delete(itemRef);
    if (subscriptionToDelete.budgetCategoryId) {
      await updateMonthlyBudget(transaction, null, oldBudgetItemsSnapshot, null, currentRate, subscriptionToDelete);
    }
  });
}
