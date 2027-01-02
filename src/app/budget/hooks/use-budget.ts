'use client';

import { useState, useEffect, useCallback } from 'react';
import { generateUUID } from '@/lib/utils';
import type { BudgetItem, BudgetItemType } from '@/types';
import { useToast } from '@/hooks/use-toast';
import * as BudgetService from '@/app/budget/services/budget-service';
import * as DebtService from '@/app/debt/services/debt-service';
import { useAccountDetails } from '@/hooks/use-transferees';
import { useFirestore } from '@/firebase';
import { format, addMonths, parse } from 'date-fns';
import { collection, query, where, getDocs, limit, doc, getDoc } from 'firebase/firestore';
import { addTransaction, deleteTransaction } from '@/app/monthly-budget/services/monthly-budget-service';
import { bulkFundSinkingFunds, bulkWithdrawSinkingFunds, getSavingsItems } from '@/services/savings-service';
import * as SettingsService from '@/services/settings-service';
import { calculateMonthlyAmount, getExchangeRateForItem } from '@/app/savings/hooks/use-savings';

const SINKING_FUNDS_CATEGORY_ID = 'KbWSJVpQRZBOTmu8HxjI';

export function useBudget(selectedMonth: string = format(new Date(), 'yyyy-MM'), onMutation?: () => void) {
  const [budgetItems, setBudgetItems] = useState<BudgetItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();
  const { fetchAccounts } = useAccountDetails();
  const db = useFirestore();

  const fetchBudgetItems = useCallback(async () => {
      if (!db) return;
      try {
        setIsLoading(true);
        // Load regular budget items relative to the selected month
        const fetchedItems = await BudgetService.getBudgetItems(db, selectedMonth);
        const regularItems = fetchedItems.filter(item => item.type !== 'Debt Payments');

        // Fetch current and next month's debts and sinking funds dynamically relative to selected month
        const currentMonth = selectedMonth;
        const nextMonth = format(addMonths(parse(selectedMonth + '-01', 'yyyy-MM-dd', new Date()), 1), 'yyyy-MM');
        
        const [currentDebts, nextDebts, allSavingsItems, exchangeRate] = await Promise.all([
          DebtService.getDebts(currentMonth),
          DebtService.getDebts(nextMonth),
          getSavingsItems('all').catch(() => []),
          SettingsService.getExchangeRate().catch(() => 1.35),
        ]);

        const computeSinkingFundsMonthlyForMonth = (monthStr: string) => {
          const refDate = parse(monthStr + '-01', 'yyyy-MM-dd', new Date());
          let sum = 0;
          for (const sf of allSavingsItems) {
            if (sf.status === 'inactive') continue;
            const rate = getExchangeRateForItem(sf, exchangeRate);
            sum += calculateMonthlyAmount(sf, refDate) * rate;
          }
          return Math.round(sum * 100) / 100;
        };

        const currentMonthSfTotal = computeSinkingFundsMonthlyForMonth(currentMonth);
        const nextMonthSfTotal = computeSinkingFundsMonthlyForMonth(nextMonth);

        // Keep the live EFT to Sinking Funds transfer row aligned with the selected month's active monthly total
        // (including when Scheduled is checked, until it is marked Complete)
        const syncedRegularItems = regularItems.map(item => {
          const isSfTransfer =
            item.type === 'Transfers' &&
            (item.id.startsWith('sinking-funds-transfer') ||
              item.originalId?.startsWith('sinking-funds-transfer'));
          if (isSfTransfer && !item.completed) {
            const liveAmount = item.isNextMonthView ? nextMonthSfTotal : currentMonthSfTotal;
            const updatedSplits = Array.isArray(item.splits)
              ? item.splits.map(s =>
                  s.type === 'expense' && s.categoryId === SINKING_FUNDS_CATEGORY_ID
                    ? { ...s, amount: liveAmount }
                    : s
                )
              : item.splits;
            return {
              ...item,
              amount: liveAmount,
              splits: updatedSplits,
            };
          }
          return item;
        });

        const virtualDebtItems: BudgetItem[] = [];
        
        currentDebts.forEach(debt => {
          if (debt.archived && (debt.balance || 0) <= 0) return;
          virtualDebtItems.push({
            id: `virtual-debt-current-${debt.id}`,
            type: 'Debt Payments',
            category: 'N/A',
            description: debt.name,
            amount: debt.plannedPayment || 0,
            date: debt.dueDate || `${currentMonth}-01`,
            frequency: 'One-Time',
            completed: debt.paid || false,
            forNextMonth: false,
            isNextMonthView: false,
            isVirtual: true,
            debtId: debt.id,
            debtType: debt.debtType || 'Credit Card',
            paymentMethod: debt.paymentMethod || null,
            transactionId: (debt as any).transactionId || null,
          } as any);
        });

        nextDebts.forEach(debt => {
          if (debt.archived && (debt.balance || 0) <= 0) return;
          virtualDebtItems.push({
            id: `virtual-debt-next-${debt.id}`,
            type: 'Debt Payments',
            category: 'N/A',
            description: debt.name,
            amount: debt.minimumPayment || 0,
            date: debt.dueDate || `${nextMonth}-01`,
            frequency: 'One-Time',
            completed: false,
            forNextMonth: true,
            isNextMonthView: true,
            isVirtual: true,
            debtId: debt.id,
            debtType: debt.debtType || 'Credit Card',
            paymentMethod: debt.paymentMethod || null,
            transactionId: (debt as any).transactionId || null,
          } as any);
        });

        setBudgetItems([...syncedRegularItems, ...virtualDebtItems]);
      } catch (error: any) {
        console.error('Failed to load budget items:', error);
        toast({
          title: 'Error',
          description: 'Failed to load budget items from the database.',
          variant: 'destructive',
        });
      } finally {
        setIsLoading(false);
      }
    }, [toast, db, selectedMonth]);

  useEffect(() => {
    fetchBudgetItems();
  }, [fetchBudgetItems]);

  const addBudgetItem = useCallback(async (itemData: Omit<BudgetItem, 'id'>) => {
    if (!db) return;
    try {
      await BudgetService.addBudgetItem(db, itemData);
      await fetchBudgetItems();
      if (itemData.type === 'Income' || itemData.type === 'Transfers') {
        await fetchAccounts();
      }
      onMutation?.();
    } catch (error) {
      console.error('Failed to add budget item:', error);
      toast({
        title: 'Error',
        description: 'Failed to add the new budget item.',
        variant: 'destructive',
      });
    }
  }, [toast, fetchAccounts, fetchBudgetItems, db, onMutation]);

  const updateBudgetItem = useCallback(async (id: string, itemData: Partial<Omit<BudgetItem, 'id' | 'originalId'>>, updateType?: 'instance' | 'pattern') => {
    if (!db) return;
    try {
      await BudgetService.updateBudgetItem(db, id, itemData, updateType);
      await fetchBudgetItems();
      if (itemData.type === 'Income' || itemData.type === 'Transfers') {
        await fetchAccounts();
      }
      onMutation?.();
    } catch (error) {
      console.error('Failed to update budget item:', error);
      toast({
        title: 'Error',
        description: 'Failed to update the budget item.',
        variant: 'destructive',
      });
    }
  }, [toast, fetchAccounts, fetchBudgetItems, db, onMutation]);

  const deleteBudgetItem = useCallback(async (id: string, deleteType?: 'instance' | 'pattern') => {
    if (!db) return;
    try {
      await BudgetService.deleteBudgetItem(db, id, deleteType);
      await fetchBudgetItems();
      onMutation?.();
    } catch (error) {
      console.error('Failed to delete budget item:', error);
      toast({
        title: 'Error',
        description: 'Failed to delete the budget item.',
        variant: 'destructive',
      });
    }
  }, [toast, fetchBudgetItems, db, onMutation]);

  const toggleBudgetItemCompleted = useCallback(async (id: string, completed: boolean) => {
    if (id.startsWith('virtual-debt-')) {
      const parts = id.split('-');
      const forNextMonth = parts[2] === 'next';
      const debtId = parts.slice(3).join('-');

      const month = forNextMonth
        ? format(addMonths(parse(selectedMonth + '-01', 'yyyy-MM-dd', new Date()), 1), 'yyyy-MM')
        : selectedMonth;

      const item = budgetItems.find(i => i.id === id) as any;

      try {
        if (!completed) {
          let transactionId: string | null = item?.transactionId || null;

          if (db && item && (Number(item.amount) || 0) > 0 && !transactionId) {
            // Resolve source account from debt paymentMethod (defaulting to Wealthsimple PAP/Clearing Acct.)
            const accountName = item.paymentMethod || 'Wealthsimple PAP/Clearing Acct.';
            let sourceAccountId = '';
            const accQ = query(collection(db, 'transferees'), where('name', '==', accountName), limit(1));
            const accSnap = await getDocs(accQ);
            if (!accSnap.empty) {
              sourceAccountId = accSnap.docs[0].id;
            } else {
              const fallbackQ = query(collection(db, 'transferees'), where('name', '==', 'Wealthsimple PAP/Clearing Acct.'), limit(1));
              const fallbackSnap = await getDocs(fallbackQ);
              if (!fallbackSnap.empty) {
                sourceAccountId = fallbackSnap.docs[0].id;
              }
            }

            // Resolve Monthly Budget debt category so Monthly Budget Spent updates automatically
            const categoryNameByDebtType: Record<string, string> = {
              'Credit Card': 'Credit Cards',
              'Loan': 'Loans',
              'Line of Credit': 'Line of Credit',
            };
            const targetCatName = categoryNameByDebtType[item.debtType || 'Credit Card'] || 'Credit Cards';
            let categoryId: string | undefined;
            const catQ = query(collection(db, 'budget-categories'), where('name', '==', targetCatName), limit(1));
            const catSnap = await getDocs(catQ);
            if (!catSnap.empty) {
              categoryId = catSnap.docs[0].id;
            }

            const todayMonth = format(new Date(), 'yyyy-MM');
            const txDate = month === todayMonth ? format(new Date(), 'yyyy-MM-dd') : `${month}-01`;
            const roundedAmount = Math.round((Number(item.amount) || 0) * 100) / 100;

            const createdTx = await addTransaction(
              db,
              {
                description: `Debt Payment: ${item.description}`,
                amount: roundedAmount,
                date: txDate,
                sourceAccountId: sourceAccountId || undefined,
                splits: [
                  {
                    id: generateUUID(),
                    type: 'expense' as const,
                    amount: roundedAmount,
                    categoryId,
                    budgetItemName: item.description,
                  },
                ],
              },
              true
            );
            transactionId = createdTx.id;
          }

          await DebtService.updateDebt(debtId, month, { paid: true, transactionId } as any);
        } else {
          if (db && item?.transactionId) {
            await deleteTransaction(db, item.transactionId);
          }
          await DebtService.updateDebt(debtId, month, { paid: false, transactionId: null } as any);
        }

        await Promise.all([fetchBudgetItems(), fetchAccounts()]);
        onMutation?.();
      } catch (error) {
        console.error('Failed to toggle virtual debt:', error);
        toast({
          title: 'Error',
          description: 'Failed to update debt payment status.',
          variant: 'destructive',
        });
      }
      return;
    }

    if (!db) return;
    const item = budgetItems.find(i => i.id === id);
    if (!item) return;

    const originalItems = [...budgetItems];
    
    if (!completed) {
      try {
        let transactionId = item.transactionId || null;
        
        if (item.type === 'Transfers') {
          let sourceAccountId = '';
          if (item.transferFrom) {
            const q = query(collection(db, 'transferees'), where('name', '==', item.transferFrom), limit(1));
            const snap = await getDocs(q);
            if (!snap.empty) sourceAccountId = snap.docs[0].id;
          }

          const isExternalEtransfer = Boolean(
            item.transferTo &&
            (item.transferTo.startsWith('E-Transfer:') || item.transferTo === 'E-Transfer (External)')
          );
          const externalPayee = isExternalEtransfer && item.transferTo?.startsWith('E-Transfer:')
            ? item.transferTo.slice('E-Transfer:'.length).trim()
            : undefined;

          const isSfTransfer =
            item.description === 'EFT to Sinking Funds' ||
            item.id.startsWith('sinking-funds-transfer') ||
            Boolean(item.originalId?.startsWith('sinking-funds-transfer'));

          let destAccountId = '';
          if (!isExternalEtransfer && item.transferTo) {
            const q = query(collection(db, 'transferees'), where('name', '==', item.transferTo), limit(1));
            const snap = await getDocs(q);
            if (!snap.empty) destAccountId = snap.docs[0].id;
          }

          let txSplits: any[] = [];
          if (item.splits && item.splits.length > 0 && !isSfTransfer) {
            txSplits = item.splits.map(s => {
              const resolvedDestId =
                s.destinationAccountId || (!isExternalEtransfer && destAccountId ? destAccountId : undefined);
              const resolvedType = resolvedDestId ? 'transfer' : s.type;
              return {
                id: generateUUID(),
                type: resolvedType,
                amount: s.amount,
                categoryId: s.categoryId || undefined,
                budgetItemName: s.budgetItemName || undefined,
                destinationAccountId: resolvedDestId,
              };
            });
          } else if (isExternalEtransfer) {
            txSplits = [{
              id: generateUUID(),
              type: 'expense',
              amount: item.amount,
              categoryId: item.budgetCategoryId || undefined,
              budgetItemName: item.description,
            }];
          } else {
            txSplits = [{
              id: generateUUID(),
              type: 'transfer',
              amount: item.amount,
              destinationAccountId: destAccountId || undefined
            }];
          }

          const txData = {
            description: item.description,
            ...(externalPayee ? { payee: externalPayee } : {}),
            amount: item.amount,
            date: item.date,
            sourceAccountId: sourceAccountId || undefined,
            splits: txSplits
          };

          const createdTx = await addTransaction(db, txData);
          transactionId = createdTx.id;
        } else if (item.type === 'Pre-Authorized Payments') {
          let sourceAccountId = '';
          let paymentMethod = '';

          if (item.budgetCategoryId) {
            const catDoc = await getDoc(doc(db, 'budget-categories', item.budgetCategoryId));
            if (catDoc.exists()) {
              const catData = catDoc.data();
              paymentMethod = catData.paymentMethod || '';

              if (!paymentMethod && catData.parentId) {
                const parentDoc = await getDoc(doc(db, 'budget-categories', catData.parentId));
                if (parentDoc.exists()) {
                  paymentMethod = parentDoc.data().paymentMethod || '';
                }
              }
            }
          }

          if (!paymentMethod) {
            paymentMethod = 'Wealthsimple PAP/Clearing Acct.';
          }

          const q = query(collection(db, 'transferees'), where('name', '==', paymentMethod), limit(1));
          const snap = await getDocs(q);
          if (!snap.empty) {
            sourceAccountId = snap.docs[0].id;
          } else {
            const fallbackQ = query(collection(db, 'transferees'), where('name', '==', 'Wealthsimple PAP/Clearing Acct.'), limit(1));
            const fallbackSnap = await getDocs(fallbackQ);
            if (!fallbackSnap.empty) {
              sourceAccountId = fallbackSnap.docs[0].id;
            }
          }

          const txSplits = [{
            id: generateUUID(),
            type: 'expense' as const,
            amount: item.amount,
            categoryId: item.budgetCategoryId || undefined,
            budgetItemName: item.description
          }];

          const txData = {
            description: item.description,
            amount: item.amount,
            date: item.date,
            sourceAccountId: sourceAccountId || undefined,
            splits: txSplits
          };

          const createdTx = await addTransaction(db, txData, true);
          transactionId = createdTx.id;
        } else if (item.type === 'Income') {
          let destAccountId = item.destinationAccountId || '';
          if (!destAccountId) {
            const fallbackQ = query(collection(db, 'transferees'), where('name', '==', 'Wealthsimple PAP/Clearing Acct.'), limit(1));
            const fallbackSnap = await getDocs(fallbackQ);
            if (!fallbackSnap.empty) {
              destAccountId = fallbackSnap.docs[0].id;
            }
          }

          const txSplits = [{
            id: generateUUID(),
            type: 'income' as const,
            amount: item.amount,
            categoryId: item.budgetCategoryId || undefined,
            budgetItemName: item.description,
            destinationAccountId: destAccountId || undefined
          }];

          // If this income is marked "For Next Month's Budget" (e.g. received on the 25th of the prior month),
          // date the ledger transaction on the 1st of its target budget month so that month's
          // Transaction Ledger and mobile activity feed reflect the income accurately.
          const rawDate = item.date.split('T')[0];
          const txDate = item.forNextMonth
            ? format(addMonths(parse(rawDate, 'yyyy-MM-dd', new Date()), 1), 'yyyy-MM-01')
            : item.date;

          const txData = {
            description: `Income: ${item.description}`,
            ...(item.forNextMonth ? { notes: `Received ${rawDate} (for next month's budget)` } : {}),
            amount: item.amount,
            date: txDate,
            splits: txSplits
          };

          const createdTx = await addTransaction(db, txData, true);
          transactionId = createdTx.id;
        }

        setBudgetItems(prev =>
          prev.map(i =>
            i.id === id ? { ...i, completed: true, transactionId } : i
          )
        );
        const isSfTransfer =
          item.description === 'EFT to Sinking Funds' ||
          item.id.startsWith('sinking-funds-transfer') ||
          Boolean(item.originalId?.startsWith('sinking-funds-transfer'));

        await BudgetService.updateBudgetItem(db, id, {
          completed: true,
          transactionId,
          ...(isSfTransfer ? { amount: item.amount } : {}),
        });
        // If this is the EFT to Sinking Funds transfer, auto-fund all active sinking fund items
        if (isSfTransfer) {
          await bulkFundSinkingFunds(selectedMonth);
        }
        await fetchAccounts();
        onMutation?.();
      } catch (error) {
        console.error('Failed to complete budget item and write transaction:', error);
        setBudgetItems(originalItems);
        toast({
          title: 'Error',
          description: 'Failed to complete item and log transaction.',
          variant: 'destructive',
        });
      }
    } else {
      try {
        if ((item.type === 'Transfers' || item.type === 'Pre-Authorized Payments' || item.type === 'Income') && item.transactionId) {
          await deleteTransaction(db, item.transactionId);
        }

        setBudgetItems(prev =>
          prev.map(i =>
            i.id === id ? { ...i, completed: false, transactionId: null } : i
          )
        );
        await BudgetService.updateBudgetItem(db, id, { completed: false, transactionId: null });
        // If this is the EFT to Sinking Funds transfer, reverse the auto-funding
        if (item.description === 'EFT to Sinking Funds' || item.id.startsWith('sinking-funds-transfer')) {
          await bulkWithdrawSinkingFunds(selectedMonth);
        }
        await fetchAccounts();
        onMutation?.();
      } catch (error) {
        console.error('Failed to revert budget item completion:', error);
        setBudgetItems(originalItems);
        toast({
          title: 'Error',
          description: 'Failed to revert completion.',
          variant: 'destructive',
        });
      }
    }
  }, [budgetItems, toast, db, fetchBudgetItems, fetchAccounts, selectedMonth, onMutation]);

  const cycleBudgetItems = useCallback(async (itemType: BudgetItemType) => {
    if (!db) return;
    try {
      await BudgetService.cycleBudgetItems(db, itemType);
      await fetchBudgetItems();
      onMutation?.();
      toast({
        title: 'Success!',
        description: `${itemType} have been cycled for the next month.`,
      });
    } catch (error) {
      console.error(`Failed to cycle ${itemType}:`, error);
      toast({
        title: 'Error',
        description: `Could not cycle ${itemType}.`,
        variant: 'destructive',
      });
    }
  }, [fetchBudgetItems, toast, db, onMutation]);

  const toggleBudgetItemScheduled = useCallback(async (id: string, scheduled: boolean) => {
    if (!db) return;
    const item = budgetItems.find(i => i.id === id);
    if (!item) return;

    const originalItems = [...budgetItems];
    try {
      setBudgetItems(prev =>
        prev.map(i =>
          i.id === id ? { ...i, scheduled: !scheduled } : i
        )
      );
      await BudgetService.updateBudgetItem(db, id, { scheduled: !scheduled });
      onMutation?.();
    } catch (error) {
      console.error('Failed to toggle budget item scheduled status:', error);
      setBudgetItems(originalItems);
      toast({
        title: 'Error',
        description: 'Failed to update scheduled status.',
        variant: 'destructive',
      });
    }
  }, [db, budgetItems, onMutation, toast]);

  return { 
    budgetItems, 
    addBudgetItem, 
    updateBudgetItem, 
    deleteBudgetItem, 
    toggleBudgetItemCompleted, 
    toggleBudgetItemScheduled,
    cycleBudgetItems,
    isLoading,
    fetchBudgetItems,
  };
}
