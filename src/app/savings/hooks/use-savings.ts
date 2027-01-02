'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { format } from 'date-fns';
import type { SavingsItem } from '@/types';
import { useToast } from '@/hooks/use-toast';
import * as SavingsService from '@/services/savings-service';
import { useSelectedAccount } from '@/hooks/use-selected-account';
import { initializeFirebase } from '@/firebase';

export function getExchangeRateForItem(item: SavingsItem, currentRate: number | null): number {
  if (item.currency !== 'USD') return 1;
  if (item.exchangeRateType === '5year') return 1.3344;
  if (item.exchangeRateType === '10year') return 1.3260;
  return currentRate || 1.35;
}

export function getActiveCycle(item: Omit<SavingsItem, 'monthlyAmount'>, referenceDate?: Date) {
  const today = referenceDate ?? new Date();

  // Multi-date / milestone fund: pick the next uncompleted milestone strictly after the reference month
  if (Array.isArray(item.milestones) && item.milestones.length > 0) {
    const sorted = [...item.milestones]
      .filter(m => Boolean(m.dueDate))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const uncompleted = sorted.filter(m => !m.completed);

    if (uncompleted.length > 0) {
      let earlierUncompletedSum = 0;
      let previousMilestoneDate: string | null = null;

      for (let i = 0; i < uncompleted.length; i++) {
        const m = uncompleted[i];
        const dueDateObj = parseLocalDate(m.dueDate);
        const monthsRemaining =
          (dueDateObj.getFullYear() - today.getFullYear()) * 12 +
          (dueDateObj.getMonth() - today.getMonth());

        if (monthsRemaining > 0) {
          // Determine cycle start: either the previous milestone's due date (completed or not) or activatedAt
          const idxInAll = sorted.findIndex(x => x.id === m.id);
          if (idxInAll > 0) {
            previousMilestoneDate = sorted[idxInAll - 1].dueDate;
          }
          return {
            dueDate: m.dueDate,
            totalCost: m.amount || 0,
            goal: item.goal || 0,
            cycleStartDate: previousMilestoneDate || item.activatedAt || null,
            priorUncompletedAmount: earlierUncompletedSum,
            activeMilestoneId: m.id,
            activeMilestoneLabel: m.label || null,
          };
        }

        earlierUncompletedSum += m.amount || 0;
      }

      // All uncompleted milestones are in the current month or past -> show the earliest uncompleted one
      const earliest = uncompleted[0];
      return {
        dueDate: earliest.dueDate,
        totalCost: earliest.amount || 0,
        goal: item.goal || 0,
        cycleStartDate: item.activatedAt || null,
        priorUncompletedAmount: 0,
        activeMilestoneId: earliest.id,
        activeMilestoneLabel: earliest.label || null,
      };
    }
  }

  const currentCycle = {
    dueDate: item.dueDate,
    totalCost: item.totalCost || 0,
    goal: item.goal || 0,
    cycleStartDate: item.activatedAt || null,
    priorUncompletedAmount: 0,
    activeMilestoneId: null as string | null,
    activeMilestoneLabel: null as string | null,
  };

  if (!item.previousCycles || item.previousCycles.length === 0) {
    return currentCycle;
  }

  const allCycles = [...item.previousCycles, currentCycle].filter(c => c.dueDate);
  allCycles.sort((a, b) => parseLocalDate(a.dueDate!).getTime() - parseLocalDate(b.dueDate!).getTime());

  for (const cycle of allCycles) {
    if (cycle.dueDate) {
      const dueDateObj = parseLocalDate(cycle.dueDate);
      const yearDiff = dueDateObj.getFullYear() - today.getFullYear();
      const monthDiff = dueDateObj.getMonth() - today.getMonth();
      const monthsRemaining = yearDiff * 12 + monthDiff;

      if (monthsRemaining > 0) {
        return {
          ...cycle,
          cycleStartDate: item.activatedAt || null,
          priorUncompletedAmount: 0,
          activeMilestoneId: null,
          activeMilestoneLabel: null,
        };
      }
    }
  }

  return currentCycle;
}

export function parseLocalDate(dateStr: string): Date {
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

export function getSavingWindowInfo(
  item: Omit<SavingsItem, 'monthlyAmount'>,
  referenceDate?: Date
): { months: number; label: string; isFundedForMonth?: boolean } | null {
  if (item.status === 'inactive') return null;

  const refDate = referenceDate ?? new Date();
  const refMonthStr = format(refDate, 'yyyy-MM');
  if (item.lastFundedMonth && item.lastFundedMonth === refMonthStr) {
    return {
      months: 0,
      label: `Funded for ${format(refDate, 'MMM')}`,
      isFundedForMonth: true,
    };
  }

  if (item.isCustomGoal) return null;

  const activeCycle = getActiveCycle(item, referenceDate);
  if (!activeCycle.dueDate) return null;

  const totalCost = activeCycle.totalCost || 0;
  const effectiveSaved = Math.max(0, (item.amount || 0) - (activeCycle.priorUncompletedAmount || 0));
  if (totalCost > 0 && effectiveSaved >= totalCost) return null;

  const dueDate = parseLocalDate(activeCycle.dueDate);

  let effectiveRefYear = refDate.getFullYear();
  let effectiveRefMonth = refDate.getMonth();

  if (activeCycle.cycleStartDate && effectiveSaved <= 0.005) {
    const startDate = parseLocalDate(activeCycle.cycleStartDate);
    if (
      startDate.getFullYear() === effectiveRefYear &&
      startDate.getMonth() === effectiveRefMonth &&
      startDate.getDate() > 1
    ) {
      effectiveRefMonth += 1;
    }
  }

  const monthsUntilDue =
    (dueDate.getFullYear() - effectiveRefYear) * 12 +
    (dueDate.getMonth() - effectiveRefMonth);
  if (monthsUntilDue <= 0) return null;

  const firstMonthDate = new Date(effectiveRefYear, effectiveRefMonth, 1);
  const lastMonthDate = new Date(dueDate.getFullYear(), dueDate.getMonth() - 1, 1);
  const firstLabel = format(firstMonthDate, 'MMM');
  const lastLabel = format(lastMonthDate, 'MMM');

  const label =
    monthsUntilDue === 1
      ? `1 mo (${firstLabel})`
      : `${monthsUntilDue} mos (${firstLabel}–${lastLabel})`;

  return { months: monthsUntilDue, label, isFundedForMonth: false };
}

export function calculateMonthlyAmount(item: Omit<SavingsItem, 'monthlyAmount'>, referenceDate?: Date): number {
  if (item.status === 'inactive') {
    return 0;
  }

  const refDate = referenceDate ?? new Date();
  const refMonthStr = format(refDate, 'yyyy-MM');

  // Already funded for this month -> $0 more needed this month
  if (item.lastFundedMonth && item.lastFundedMonth === refMonthStr) {
    return 0;
  }

  const activeCycle = getActiveCycle(item, referenceDate);
  const isCustomGoal = item.isCustomGoal;

  if (isCustomGoal && activeCycle.goal != null) {
    return activeCycle.goal;
  }

  const totalCost = activeCycle.totalCost || 0;
  const effectiveSaved = Math.max(0, (item.amount || 0) - (activeCycle.priorUncompletedAmount || 0));

  // Fully funded funds do not require further monthly contributions
  if (totalCost > 0 && effectiveSaved >= totalCost) {
    return 0;
  }

  if (activeCycle.dueDate) {
    const dueDate = parseLocalDate(activeCycle.dueDate);

    // Count saving months up to (and including) the month BEFORE the due month,
    // so the full amount is ready at the START of the due month.
    // If a fund was activated mid-month (after the 1st) in the same month as refDate
    // with $0 saved, saving starts on the 1st of the following month.
    let effectiveRefYear = refDate.getFullYear();
    let effectiveRefMonth = refDate.getMonth();

    if (activeCycle.cycleStartDate && effectiveSaved <= 0.005) {
      const startDate = parseLocalDate(activeCycle.cycleStartDate);
      if (
        startDate.getFullYear() === effectiveRefYear &&
        startDate.getMonth() === effectiveRefMonth &&
        startDate.getDate() > 1
      ) {
        effectiveRefMonth += 1;
      }
    }

    const monthsUntilDue =
      (dueDate.getFullYear() - effectiveRefYear) * 12 +
      (dueDate.getMonth() - effectiveRefMonth);
    if (monthsUntilDue <= 0) {
      return 0;
    }

    const remainingCost = Math.max(0, totalCost - effectiveSaved);
    return remainingCost / monthsUntilDue;
  }

  // If no due date, fall back to recurrence
  if (!activeCycle.dueDate && item.recurrence) {
    const remainingCost = Math.max(0, totalCost - (item.amount || 0));
    let planned = 0;
    switch (item.recurrence) {
      case 'Quarterly':
        planned = totalCost / 3;
        break;
      case 'Semi-Annually':
      case 'Semi-Annually (Custom)':
        planned = totalCost / 6;
        break;
      case 'Annually':
        planned = totalCost / 12;
        break;
      case 'Bi-Annually':
        planned = totalCost / 24;
        break;
      default:
        planned = 0;
    }
    return Math.min(planned, remainingCost);
  }

  return item.goal ?? 0;
}


export function useSavings() {
  const [savingsItems, setSavingsItems] = useState<SavingsItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();
  const { selectedAccountId } = useSelectedAccount();
  
  const isFetching = useRef(false);

  const fetchAllData = useCallback(async (accountId: string | null) => {
    const targetAccountId = (!accountId || accountId === '' || accountId === 'null') ? 'all' : accountId;
    if (isFetching.current) return;

    try {
      isFetching.current = true;
      setIsLoading(true);
      const fetchedItems = await SavingsService.getSavingsItems(targetAccountId);
      const calculatedItems = fetchedItems.map(item => ({
        ...item,
        monthlyAmount: calculateMonthlyAmount(item)
      }));
      setSavingsItems(calculatedItems);
    } catch (error) {
      console.error('Failed to load savings data:', error);
      toast({
        title: 'Error',
        description: 'Failed to load savings data.',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
      isFetching.current = false;
    }
  }, [toast]);

  useEffect(() => {
    fetchAllData(selectedAccountId);
  }, [selectedAccountId, fetchAllData]);

  const getUserId = () => {
    const { auth } = initializeFirebase();
    return auth.currentUser?.uid;
  };

  const fundSinkingFund = async (fundId: string, amount: number) => {
    const userId = getUserId();
    if (!userId) return;
    try {
      await SavingsService.fundSinkingFund(fundId, amount, userId);
      await fetchAllData(selectedAccountId);
    } catch (error) {
      console.error(error);
      throw error;
    }
  };

  const withdrawFromSinkingFund = async (fundId: string, amount: number) => {
    const userId = getUserId();
    if (!userId) return;
    try {
      await SavingsService.withdrawFromSinkingFund(fundId, amount, userId);
      await fetchAllData(selectedAccountId);
    } catch (error) {
      console.error(error);
      throw error;
    }
  };

  const resetSinkingFund = async (fundId: string) => {
    try {
      await SavingsService.resetSinkingFund(fundId);
      await fetchAllData(selectedAccountId);
    } catch (error) {
      console.error(error);
      throw error;
    }
  };

  const transferSinkingFund = async (fromFundId: string, toFundId: string, amount: number) => {
    try {
      await SavingsService.transferSinkingFund(fromFundId, toFundId, amount);
      await fetchAllData(selectedAccountId);
    } catch (error) {
      console.error(error);
      throw error;
    }
  };

  const addSavingsItem = async (itemData: Omit<SavingsItem, 'id' | 'monthlyAmount'>) => {
    try {
      await SavingsService.addSavingsItem(itemData);
      await fetchAllData(selectedAccountId);
      toast({ title: 'Success', description: 'Sinking fund added.' });
    } catch (error) {
      console.error(error);
      toast({ title: 'Error', description: 'Failed to add sinking fund.', variant: 'destructive' });
    }
  };

  const updateSavingsItem = async (id: string, itemData: Partial<Omit<SavingsItem, 'id' | 'monthlyAmount'>>) => {
    try {
      await SavingsService.updateSavingsItem(id, itemData);
      await fetchAllData(selectedAccountId);
      toast({ title: 'Success', description: 'Sinking fund updated.' });
    } catch (error) {
      console.error(error);
      toast({ title: 'Error', description: 'Failed to update sinking fund.', variant: 'destructive' });
    }
  };

  const deleteSavingsItem = async (id: string) => {
    try {
      setSavingsItems(prev => prev.filter(item => item.id !== id));
      await SavingsService.deleteSavingsItem(id);
    } catch (error) {
      await fetchAllData(selectedAccountId);
      toast({ title: 'Error', description: 'Failed to delete fund.', variant: 'destructive' });
    }
  };

  return { 
    savingsItems, 
    isLoading, 
    addSavingsItem,
    updateSavingsItem,
    deleteSavingsItem,
    fundSinkingFund,
    withdrawFromSinkingFund,
    resetSinkingFund,
    transferSinkingFund,
    fetchSavingsItems: () => fetchAllData(selectedAccountId)
  };
}