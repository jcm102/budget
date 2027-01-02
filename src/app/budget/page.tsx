'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { RefreshCw, Printer, Banknote, Wallet, Clock, ArrowRightLeft, ChevronLeft, ChevronRight, SlidersHorizontal, CreditCard, PiggyBank, ShoppingBag, ExternalLink, Handshake } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useBudget } from '@/app/budget/hooks/use-budget';
import { useState, useMemo, useEffect, useCallback } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { IncomeTable } from '@/app/budget/components/income-table';
import { PaPaymentsTable, computeChequingPapRows } from '@/app/budget/components/pa-payments-table';
import { PaPaymentsCcTable, computeCcPapRows, isCcPapPaymentMethod } from '@/app/budget/components/pa-payments-cc-table';
import { SpendingBudgetTable, computeSpendingBudgetRows } from '@/app/budget/components/spending-budget-table';
import { TransfersTable } from '@/app/budget/components/transfers-table';
import { Skeleton } from '@/components/ui/skeleton';
import { DebtPaymentsTable } from '@/app/budget/components/debt-payments-table';
import { PendingPaymentsModal } from '@/app/budget/components/pending-payments-modal';
import { CustomizeKeyAccountsDialog } from '@/app/budget/components/customize-key-accounts-dialog';
import { format, addMonths, subMonths, parse } from 'date-fns';
import { Input } from '@/components/ui/input';
import { useAccountDetails } from '@/hooks/use-transferees';
import { useDebt } from '@/app/debt/hooks/use-debt';
import { useMonthlyBudget } from '@/app/monthly-budget/hooks/use-monthly-budget';
import { useTransactions } from '@/app/monthly-budget/hooks/use-transactions';
import { useToast } from '@/hooks/use-toast';
import { useExchangeRate } from '@/hooks/use-exchange-rate';
import { calculateMonthlyAmount, getExchangeRateForItem } from '@/app/savings/hooks/use-savings';
import * as SettingsService from '@/services/settings-service';
import * as DebtService from '@/app/debt/services/debt-service';
import * as SavingsService from '@/services/savings-service';
import type { SavingsItem } from '@/types';
import { cn } from '@/lib/utils';

const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
};

const isWsPapClearingAccount = (name?: string | null) => {
  const normalized = (name || '').trim().toLowerCase();
  return normalized === 'wealthsimple pap/clearing acct.' || normalized === 'wealthsimple pap/clearing acct';
};

const isWsSpendingAccount = (name?: string | null) => {
  return (name || '').trim().toLowerCase() === 'wealthsimple spending';
};

const isWsSinkingFundsAccount = (name?: string | null) => {
  return (name || '').trim().toLowerCase() === 'wealthsimple sinking funds';
};

export default function BudgetPage() {
  const [selectedMonthString, setSelectedMonthString] = useState(() => format(new Date(), 'yyyy-MM'));
  const [activeTab, setActiveTab] = useState('income');
  const { budgetItems, updateBudgetItem, deleteBudgetItem, toggleBudgetItemCompleted, isLoading, fetchBudgetItems } = useBudget(selectedMonthString);
  const { accounts, fetchAccounts, isLoading: isLoadingAccounts } = useAccountDetails();
  const { debts, isLoading: isLoadingDebts } = useDebt(selectedMonthString);
  const {
    budgetItems: monthlyBudgetItems,
    categories: budgetCategories,
    isLoading: isLoadingMonthlyBudget,
  } = useMonthlyBudget(selectedMonthString);
  const {
    transactions: monthTransactions,
    fetchTransactions,
    isLoading: isLoadingTransactions,
  } = useTransactions(selectedMonthString);
  const { toast } = useToast();

  const [savedKeyAccountIds, setSavedKeyAccountIds] = useState<string[] | null>(null);
  const [isLoadingKeyAccounts, setIsLoadingKeyAccounts] = useState(true);
  const [isCustomizeOpen, setIsCustomizeOpen] = useState(false);
  const [availableDebtBudget, setAvailableDebtBudget] = useState<number>(0);
  const [savingsItems, setSavingsItems] = useState<SavingsItem[]>([]);
  const [isLoadingSavings, setIsLoadingSavings] = useState(true);
  const { exchangeRate } = useExchangeRate();

  const loadDebtPlanBudget = useCallback(async () => {
    try {
      const settings = await DebtService.getPlanSettings();
      setAvailableDebtBudget(settings.totalMonthlyPayment || 0);
    } catch (error) {
      console.error('Failed to load debt plan settings:', error);
    }
  }, []);

  const loadSavingsItems = useCallback(async () => {
    try {
      setIsLoadingSavings(true);
      const items = await SavingsService.getSavingsItems('all');
      setSavingsItems(items);
    } catch (error) {
      console.error('Failed to load sinking funds:', error);
    } finally {
      setIsLoadingSavings(false);
    }
  }, []);

  useEffect(() => {
    loadDebtPlanBudget();
    loadSavingsItems();
  }, [loadDebtPlanBudget, loadSavingsItems]);

  useEffect(() => {
    let active = true;
    const loadKeyAccounts = async () => {
      try {
        setIsLoadingKeyAccounts(true);
        const ids = await SettingsService.getKeyAccountIds();
        if (active) setSavedKeyAccountIds(ids);
      } catch (error) {
        console.error('Failed to load key account settings:', error);
      } finally {
        if (active) setIsLoadingKeyAccounts(false);
      }
    };
    loadKeyAccounts();
    return () => {
      active = false;
    };
  }, []);

  const enrichedAccounts = useMemo(() => {
    return accounts.map(acc => {
      if (acc.type === 'Credit' && acc.linkedDebtId) {
        const linkedDebt = debts.find(d => d.id === acc.linkedDebtId);
        return { ...acc, debtBalance: linkedDebt?.balance || 0 };
      }
      return acc;
    });
  }, [accounts, debts]);

  const defaultKeyAccountIds = useMemo(() => {
    const libro = enrichedAccounts.find(a => a.name === 'Libro Chequing');
    const ws = enrichedAccounts.find(a => a.name === 'Wealthsimple Mastercard');
    const eq = enrichedAccounts.find(a => a.name === 'EQ Bank Mastercard') || enrichedAccounts.find(a => a.name === 'EQ Card');
    return [libro?.id, ws?.id, eq?.id].filter((id): id is string => Boolean(id));
  }, [enrichedAccounts]);

  const activeKeyAccountIds = useMemo(() => {
    const validIds = new Set(enrichedAccounts.map(a => a.id));
    if (savedKeyAccountIds !== null) {
      return savedKeyAccountIds.filter(id => validIds.has(id));
    }
    return defaultKeyAccountIds;
  }, [savedKeyAccountIds, defaultKeyAccountIds, enrichedAccounts]);

  const displayedKeyAccounts = useMemo(() => {
    const map = new Map(enrichedAccounts.map(acc => [acc.id, acc]));
    return activeKeyAccountIds
      .map(id => map.get(id))
      .filter((acc): acc is (typeof enrichedAccounts)[number] => Boolean(acc));
  }, [enrichedAccounts, activeKeyAccountIds]);

  const handleSaveKeyAccounts = useCallback(async (nextIds: string[]) => {
    try {
      await SettingsService.updateKeyAccountIds(nextIds);
      setSavedKeyAccountIds(nextIds);
      toast({
        title: 'Key accounts updated',
        description: `Showing ${nextIds.length} ${nextIds.length === 1 ? 'account' : 'accounts'} on Budget Overview.`,
      });
    } catch (error) {
      console.error('Failed to save key accounts:', error);
      toast({
        title: 'Error',
        description: 'Could not save key account selection.',
        variant: 'destructive',
      });
    }
  }, [toast]);

  const getUnrealizedIncomeForAccount = useCallback((account: (typeof enrichedAccounts)[number]) => {
    const isLibro = account.name === 'Libro Chequing';
    return budgetItems
      .filter(item =>
        item.type === 'Income' &&
        !item.completed &&
        !item.isNextMonthView &&
        (isLibro
          ? (!item.destinationAccountId || item.destinationAccountId === account.id)
          : item.destinationAccountId === account.id)
      )
      .reduce((sum, item) => sum + item.amount, 0);
  }, [budgetItems]);

  const getBalance = (account: any) => {
    if (!account) return 0;
    return account.type === 'Credit' ? (account.debtBalance || account.balance || 0) : (account.balance || 0);
  };
  
  const handlePrint = () => {
    window.print();
  };

  const handlePrevMonth = () => {
    const d = parse(selectedMonthString + '-01', 'yyyy-MM-dd', new Date());
    setSelectedMonthString(format(subMonths(d, 1), 'yyyy-MM'));
  };

  const handleNextMonth = () => {
    const d = parse(selectedMonthString + '-01', 'yyyy-MM-dd', new Date());
    setSelectedMonthString(format(addMonths(d, 1), 'yyyy-MM'));
  };

  const handleRefreshAll = useCallback(() => {
    fetchBudgetItems();
    fetchTransactions();
    fetchAccounts();
    loadDebtPlanBudget();
    loadSavingsItems();
  }, [fetchBudgetItems, fetchTransactions, fetchAccounts, loadDebtPlanBudget, loadSavingsItems]);

  const currentMonthIncomeItems = budgetItems.filter(i => i.type === 'Income' && !i.isNextMonthView);
  const totalIncome = currentMonthIncomeItems.reduce((acc, i) => acc + i.amount, 0);
  const totalReceivedIncome = currentMonthIncomeItems
    .filter(i => i.completed)
    .reduce((acc, i) => acc + i.amount, 0);
  const currentMonthDebtItems = budgetItems.filter(i => i.type === 'Debt Payments' && !i.isNextMonthView);
  const totalDebtPayments = currentMonthDebtItems.reduce((acc, i) => acc + i.amount, 0);
  const remainingDebtPayments = currentMonthDebtItems
    .filter(i => !i.completed)
    .reduce((acc, i) => acc + i.amount, 0);
  const ccPapDebtPayments = currentMonthDebtItems
    .filter(i => isCcPapPaymentMethod((i as any).paymentMethod))
    .reduce((acc, i) => acc + i.amount, 0);

  const currentMonthTransfers = useMemo(
    () => budgetItems.filter(i => i.type === 'Transfers' && !i.isNextMonthView),
    [budgetItems]
  );
  const nextMonthTransfers = useMemo(
    () => budgetItems.filter(i => i.type === 'Transfers' && i.isNextMonthView),
    [budgetItems]
  );
  const totalTransfers = currentMonthTransfers.reduce((acc, i) => acc + i.amount, 0);
  const remainingTransfers = currentMonthTransfers
    .filter(i => !i.completed)
    .reduce((acc, i) => acc + i.amount, 0);

  const wsPapTransfersTotal = useMemo(
    () =>
      currentMonthTransfers
        .filter(i => isWsPapClearingAccount(i.transferFrom))
        .reduce((acc, i) => acc + i.amount, 0),
    [currentMonthTransfers]
  );

  const chequingPapRows = useMemo(
    () => computeChequingPapRows(budgetCategories, monthlyBudgetItems, monthTransactions, currentMonthTransfers),
    [budgetCategories, monthlyBudgetItems, monthTransactions, currentMonthTransfers]
  );

  const { totalPaChequing, remainingPAPayments, paChequingPreviewText } = useMemo(() => {
    const planned = chequingPapRows.reduce((acc, row) => acc + row.budgeted, 0);
    const remaining = chequingPapRows.reduce((acc, row) => acc + row.remaining, 0);
    const names = chequingPapRows.map(r => r.name);
    const preview =
      names.length === 0
        ? null
        : names.length <= 2
          ? names.join(', ')
          : `${names.slice(0, 2).join(', ')} +${names.length - 2} more`;
    return {
      totalPaChequing: planned,
      remainingPAPayments: remaining,
      paChequingPreviewText: preview,
    };
  }, [chequingPapRows]);

  const ccPapRows = useMemo(
    () => computeCcPapRows(budgetCategories, monthlyBudgetItems, monthTransactions),
    [budgetCategories, monthlyBudgetItems, monthTransactions]
  );

  const { totalPaCcPayments, remainingPaCcPayments, paCcPreviewText } = useMemo(() => {
    const planned = ccPapRows.reduce((acc, row) => acc + row.budgeted, 0);
    const remaining = ccPapRows.reduce((acc, row) => acc + row.remaining, 0);
    const names = ccPapRows.map(r => r.name);
    const preview =
      names.length === 0
        ? null
        : names.length <= 2
          ? names.join(', ')
          : `${names.slice(0, 2).join(', ')} +${names.length - 2} more`;
    return {
      totalPaCcPayments: planned,
      remainingPaCcPayments: remaining,
      paCcPreviewText: preview,
    };
  }, [ccPapRows]);

  const wsSpendingBudgetedTotal = useMemo(() => {
    const rows = computeSpendingBudgetRows(budgetCategories, monthlyBudgetItems, monthTransactions, 'ws-spending');
    return rows.reduce((sum, r) => sum + r.budgeted, 0);
  }, [budgetCategories, monthlyBudgetItems, monthTransactions]);

  const { sinkingFundsMonthly, sinkingFundsItemsSavedTotal } = useMemo(() => {
    const refDate = parse(selectedMonthString + '-01', 'yyyy-MM-dd', new Date());
    let monthly = 0;
    let saved = 0;
    for (const item of savingsItems) {
      const rate = getExchangeRateForItem(item, exchangeRate);
      saved += (item.amount || 0) * rate;
      if (item.status !== 'inactive') {
        monthly += calculateMonthlyAmount(item, refDate) * rate;
      }
    }
    return {
      sinkingFundsMonthly: Math.round(monthly * 100) / 100,
      sinkingFundsItemsSavedTotal: Math.round(saved * 100) / 100,
    };
  }, [savingsItems, exchangeRate, selectedMonthString]);

  const wsSinkingFundsAccount = useMemo(
    () => enrichedAccounts.find(a => isWsSinkingFundsAccount(a.name)),
    [enrichedAccounts]
  );

  const splitwiseAccount = useMemo(
    () =>
      enrichedAccounts.find(a => a.name.trim().toLowerCase() === 'splitwise') ||
      enrichedAccounts.find(a => a.type === 'IOU') ||
      null,
    [enrichedAccounts]
  );

  const splitwiseRecentTxs = useMemo(() => {
    if (!splitwiseAccount) return [];
    return monthTransactions
      .filter(
        tx =>
          tx.sourceAccountId === splitwiseAccount.id ||
          tx.paidById === splitwiseAccount.id ||
          tx.splits?.some(s => s.destinationAccountId === splitwiseAccount.id)
      )
      .slice(0, 5)
      .map(tx => {
        const isYouOwe = tx.paidById === splitwiseAccount.id || tx.sourceAccountId === splitwiseAccount.id;
        const incoming = (tx.splits || [])
          .filter(s => s.destinationAccountId === splitwiseAccount.id)
          .reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
        const amount = isYouOwe ? Number(tx.amount) || 0 : incoming;
        const dateParts = (tx.date || '').split('T')[0].split('-');
        const dateLabel =
          dateParts.length === 3
            ? format(
                new Date(parseInt(dateParts[0], 10), parseInt(dateParts[1], 10) - 1, parseInt(dateParts[2], 10)),
                'MMM d'
              )
            : tx.date;
        return {
          id: tx.id,
          description: tx.description || 'Splitwise entry',
          dateLabel,
          amount,
          isYouOwe,
        };
      });
  }, [splitwiseAccount, monthTransactions]);

  const sinkingFundsTotalSaved = useMemo(() => {
    if (wsSinkingFundsAccount) {
      const accBal = getBalance(wsSinkingFundsAccount);
      if (Math.abs(accBal) > 0.005) {
        return accBal;
      }
    }
    return sinkingFundsItemsSavedTotal;
  }, [wsSinkingFundsAccount, sinkingFundsItemsSavedTotal]);

  const sinkingFundsTransferAmount = useMemo(
    () =>
      budgetItems
        .filter(i => {
          if (i.type !== 'Transfers' || i.isNextMonthView) return false;
          const desc = (i.description || '').toLowerCase();
          const to = (i.transferTo || '').toLowerCase();
          const hasSfSplit =
            Array.isArray(i.splits) && i.splits.some(s => s.categoryId === 'KbWSJVpQRZBOTmu8HxjI');
          return (
            i.id.startsWith('sinking-funds-transfer') ||
            desc.includes('sinking fund') ||
            to.includes('sinking fund') ||
            hasSfSplit
          );
        })
        .reduce((acc, i) => acc + i.amount, 0),
    [budgetItems]
  );

  // Never double-count Sinking Funds: subtract only any portion not already inside totalTransfers
  const additionalSinkingFundsMonthly = Math.max(0, sinkingFundsMonthly - sinkingFundsTransferAmount);

  const effectiveDebtAllocation = availableDebtBudget > 0 ? availableDebtBudget : totalDebtPayments;
  // Exclude any Debt already paid via Wealthsimple (CC PAP) so it is never double-counted in WS PAP or Spending
  const wsPapDebtAllocation = Math.max(0, effectiveDebtAllocation - ccPapDebtPayments);
  const wsPapClearingPlannedTotal = totalPaChequing + wsPapTransfersTotal + wsPapDebtAllocation;

  const plannedWealthsimpleSpending = useMemo(() => {
    return (
      totalIncome -
      wsPapDebtAllocation -
      totalPaChequing -
      totalPaCcPayments -
      totalTransfers -
      additionalSinkingFundsMonthly
    );
  }, [
    totalIncome,
    wsPapDebtAllocation,
    totalPaChequing,
    totalPaCcPayments,
    totalTransfers,
    additionalSinkingFundsMonthly,
  ]);

  const currentCalendarMonth = format(new Date(), 'yyyy-MM');
  const isFutureMonthSelected = selectedMonthString > currentCalendarMonth;

  const accountsWithMonthTransactions = useMemo(() => {
    const ids = new Set<string>();
    monthTransactions.forEach(tx => {
      if (tx.sourceAccountId) ids.add(tx.sourceAccountId);
      tx.splits?.forEach(split => {
        if (split.destinationAccountId) ids.add(split.destinationAccountId);
      });
    });
    return ids;
  }, [monthTransactions]);

  const renderSummarySkeleton = () => (
    Array.from({ length: 6 }).map((_, i) => (
      <div key={i} className="p-4 border rounded-lg bg-card">
        <Skeleton className="h-5 w-24 mb-2" />
        <Skeleton className="h-7 w-32" />
      </div>
    ))
  );

  const selectedMonthLabel = format(parse(selectedMonthString + '-01', 'yyyy-MM-dd', new Date()), 'MMMM yyyy');

  return (
    <div className="container mx-auto max-w-6xl p-4 md:p-8">
      <header className="mb-8 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 no-print">

        {/* Month Selector Group */}
        <div className="flex items-center gap-2 bg-secondary/30 p-1.5 rounded-lg border border-border/80">
          <Button variant="ghost" size="icon" onClick={handlePrevMonth} className="h-9 w-9">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Input 
            type="month" 
            value={selectedMonthString} 
            onChange={(e) => e.target.value && setSelectedMonthString(e.target.value)} 
            className="w-[160px] h-9 text-center font-medium border-0 focus-visible:ring-0 bg-transparent cursor-pointer"
          />
          <Button variant="ghost" size="icon" onClick={handleNextMonth} className="h-9 w-9">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex gap-2 flex-wrap">
            <Button asChild variant="outline">
                <Link href="/monthly-budget">
                    Monthly Budget
                    <ExternalLink className="ml-2 h-4 w-4" />
                </Link>
            </Button>
            <Button variant="outline" onClick={handleRefreshAll}>
                <RefreshCw className="mr-2 h-4 w-4" />
                Refresh
            </Button>
            <Button variant="outline" onClick={handlePrint}>
                <Printer className="mr-2 h-4 w-4" />
                Print
            </Button>
        </div>
      </header>
      <main className="space-y-8">
        <div>
            <h2 className="text-3xl font-bold font-headline text-primary mb-6">Budget Overview for {selectedMonthLabel}</h2>
             <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
                {isLoading || isLoadingMonthlyBudget || isLoadingTransactions || isLoadingSavings ? renderSummarySkeleton() : (
                    <>
                        <button
                            type="button"
                            onClick={() => setActiveTab('income')}
                            className={cn(
                                'p-4 border rounded-lg bg-card text-left transition-colors hover:bg-accent/50',
                                activeTab === 'income' && 'border-primary/60 ring-1 ring-primary/20'
                            )}
                        >
                            <h4 className="text-sm text-muted-foreground">Total Income</h4>
                            <div className="grid grid-cols-2 gap-2 mt-1.5">
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Projected</span>
                                    <span className="text-lg font-semibold leading-tight block">{formatCurrency(totalIncome)}</span>
                                </div>
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Received</span>
                                    <span className={cn('text-lg font-semibold leading-tight block', totalReceivedIncome > 0 && 'text-emerald-600 dark:text-emerald-400')}>
                                        {formatCurrency(totalReceivedIncome)}
                                    </span>
                                </div>
                            </div>
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('debt')}
                            className={cn(
                                'p-4 border rounded-lg bg-card text-left transition-colors hover:bg-accent/50',
                                activeTab === 'debt' && 'border-primary/60 ring-1 ring-primary/20'
                            )}
                        >
                            <h4 className="text-sm text-muted-foreground">Total Debt Payments</h4>
                            <div className="grid grid-cols-3 gap-2 mt-1.5">
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Available</span>
                                    <span className="text-base font-semibold leading-tight block tabular-nums">{formatCurrency(availableDebtBudget)}</span>
                                </div>
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Planned</span>
                                    <span className="text-base font-semibold leading-tight block tabular-nums">{formatCurrency(totalDebtPayments)}</span>
                                </div>
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Remaining</span>
                                    <span className={cn(
                                        'text-base font-semibold leading-tight block tabular-nums',
                                        remainingDebtPayments <= 0.005
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-primary'
                                    )}>
                                        {formatCurrency(remainingDebtPayments)}
                                    </span>
                                </div>
                            </div>
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('pa')}
                            className={cn(
                                'p-4 border rounded-lg bg-card text-left transition-colors hover:bg-accent/50',
                                activeTab === 'pa' && 'border-primary/60 ring-1 ring-primary/20'
                            )}
                        >
                            <h4 className="text-sm text-muted-foreground">PA Payments (Chequing)</h4>
                            <div className="grid grid-cols-2 gap-2 mt-1.5">
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Planned</span>
                                    <span className="text-lg font-semibold leading-tight block">{formatCurrency(totalPaChequing)}</span>
                                </div>
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Remaining</span>
                                    <span className="text-lg font-semibold leading-tight block text-primary">{formatCurrency(remainingPAPayments)}</span>
                                </div>
                            </div>
                            {paChequingPreviewText && (
                                <span
                                    className="text-[11px] text-muted-foreground block mt-1 truncate"
                                    title={chequingPapRows.map(r => `${r.name}: ${formatCurrency(r.budgeted)}`).join('\n')}
                                >
                                    {chequingPapRows.length} from Monthly Budget: {paChequingPreviewText}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('pa-cc')}
                            className={cn(
                                'p-4 border rounded-lg bg-card text-left transition-colors hover:bg-accent/50',
                                activeTab === 'pa-cc' && 'border-primary/60 ring-1 ring-primary/20'
                            )}
                        >
                            <h4 className="text-sm text-muted-foreground">PA Payments (CC)</h4>
                            <div className="grid grid-cols-2 gap-2 mt-1.5">
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Planned</span>
                                    <span className="text-lg font-semibold leading-tight block">{formatCurrency(totalPaCcPayments)}</span>
                                </div>
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Remaining</span>
                                    <span className="text-lg font-semibold leading-tight block text-primary">{formatCurrency(remainingPaCcPayments)}</span>
                                </div>
                            </div>
                            {paCcPreviewText && (
                                <span
                                    className="text-[11px] text-muted-foreground block mt-1 truncate"
                                    title={ccPapRows.map(r => `${r.name}: ${formatCurrency(r.budgeted)}`).join('\n')}
                                >
                                    {ccPapRows.length} from Monthly Budget: {paCcPreviewText}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('transfers')}
                            className={cn(
                                'p-4 border rounded-lg bg-card text-left transition-colors hover:bg-accent/50',
                                activeTab === 'transfers' && 'border-primary/60 ring-1 ring-primary/20'
                            )}
                        >
                            <h4 className="text-sm text-muted-foreground">Total Transfers</h4>
                            <div className="grid grid-cols-2 gap-2 mt-1.5">
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Planned</span>
                                    <span className="text-lg font-semibold leading-tight block">{formatCurrency(totalTransfers)}</span>
                                </div>
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Remaining</span>
                                    <span className="text-lg font-semibold leading-tight block text-primary">{formatCurrency(remainingTransfers)}</span>
                                </div>
                            </div>
                            {sinkingFundsTransferAmount > 0 && (
                                <span className="text-[11px] text-muted-foreground block mt-1">
                                    Includes {formatCurrency(sinkingFundsTransferAmount)} Sinking Funds
                                </span>
                            )}
                        </button>
                        <Link
                            href="/savings"
                            className="p-4 border rounded-lg bg-card text-left transition-colors hover:bg-accent/50 block"
                        >
                            <h4 className="text-sm text-muted-foreground flex items-center gap-1.5">
                                <PiggyBank className="h-3.5 w-3.5" />
                                Sinking Funds
                            </h4>
                            <div className="grid grid-cols-2 gap-2 mt-1.5">
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Monthly</span>
                                    <span className="text-lg font-semibold leading-tight block">{formatCurrency(sinkingFundsMonthly)}</span>
                                </div>
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Total Saved</span>
                                    <span className="text-lg font-semibold leading-tight block text-primary">{formatCurrency(sinkingFundsTotalSaved)}</span>
                                </div>
                            </div>
                        </Link>
                    </>
                )}
            </div>

             <div className="mb-8">
                 <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                     <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Key Account Balances</h3>
                     <div className="flex items-center gap-1.5 no-print">
                         {splitwiseAccount && (() => {
                             const swBal = getBalance(splitwiseAccount);
                             const isOwedToYou = swBal > 0.005;
                             const isYouOwe = swBal < -0.005;
                             return (
                                 <Popover>
                                     <PopoverTrigger asChild>
                                         <Button
                                             type="button"
                                             variant="outline"
                                             size="sm"
                                             className={cn(
                                                 'h-7 px-2.5 text-xs gap-1.5 font-medium',
                                                 isOwedToYou && 'border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10',
                                                 isYouOwe && 'border-amber-500/40 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10'
                                             )}
                                             title="View Splitwise balance and recent activity"
                                         >
                                             <Handshake className="h-3.5 w-3.5" />
                                             <span>Splitwise:</span>
                                             <span className="font-semibold tabular-nums">
                                                 {isYouOwe ? '-' : isOwedToYou ? '+' : ''}
                                                 {formatCurrency(Math.abs(swBal))}
                                             </span>
                                         </Button>
                                     </PopoverTrigger>
                                     <PopoverContent align="end" className="w-80 p-4 space-y-3">
                                         <div className="flex items-start justify-between gap-2">
                                             <div>
                                                 <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                                     <Handshake className="h-3.5 w-3.5" />
                                                     {splitwiseAccount.name}
                                                 </div>
                                                 <p
                                                     className={cn(
                                                         'text-2xl font-bold tabular-nums mt-1',
                                                         isOwedToYou
                                                             ? 'text-emerald-600 dark:text-emerald-400'
                                                             : isYouOwe
                                                                 ? 'text-amber-600 dark:text-amber-400'
                                                                 : 'text-foreground'
                                                     )}
                                                 >
                                                     {formatCurrency(Math.abs(swBal))}
                                                 </p>
                                                 <span className="text-xs text-muted-foreground">
                                                     {isOwedToYou
                                                         ? 'Owed to you'
                                                         : isYouOwe
                                                             ? 'You owe'
                                                             : 'Settled up'}
                                                 </span>
                                             </div>
                                             <Button asChild variant="outline" size="sm" className="h-7 text-xs">
                                                 <Link href={`/accounts/${splitwiseAccount.id}?from=budget`}>
                                                     Open
                                                     <ExternalLink className="ml-1 h-3 w-3" />
                                                 </Link>
                                             </Button>
                                         </div>

                                         <div className="border-t pt-2.5">
                                             <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                                                 {selectedMonthLabel} Activity
                                             </div>
                                             {splitwiseRecentTxs.length > 0 ? (
                                                 <ul className="space-y-1.5 text-xs">
                                                     {splitwiseRecentTxs.map(tx => (
                                                         <li key={tx.id} className="flex items-center justify-between gap-2">
                                                             <div className="min-w-0">
                                                                 <span className="font-medium truncate block">{tx.description}</span>
                                                                 <span className="text-[11px] text-muted-foreground">{tx.dateLabel}</span>
                                                             </div>
                                                             <span
                                                                 className={cn(
                                                                     'font-semibold tabular-nums shrink-0',
                                                                     tx.isYouOwe
                                                                         ? 'text-amber-600 dark:text-amber-400'
                                                                         : 'text-emerald-600 dark:text-emerald-400'
                                                                 )}
                                                             >
                                                                 {tx.isYouOwe ? '-' : '+'}
                                                                 {formatCurrency(tx.amount)}
                                                             </span>
                                                         </li>
                                                     ))}
                                                 </ul>
                                             ) : (
                                                 <p className="text-xs text-muted-foreground">
                                                     No Splitwise entries in {selectedMonthLabel}.
                                                 </p>
                                             )}
                                         </div>
                                     </PopoverContent>
                                 </Popover>
                             );
                         })()}
                         <Button
                             type="button"
                             variant="ghost"
                             size="sm"
                             className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                             onClick={() => setIsCustomizeOpen(true)}
                         >
                             <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />
                             Customize
                         </Button>
                     </div>
                 </div>
                 <div className={cn(
                     'grid grid-cols-1 gap-4',
                     displayedKeyAccounts.length === 4 ? 'md:grid-cols-2 lg:grid-cols-4' : 'md:grid-cols-3'
                 )}>
                     {isLoadingAccounts || isLoadingDebts || isLoadingKeyAccounts ? (
                         <>
                             <Skeleton className="h-[92px] w-full" />
                             <Skeleton className="h-[92px] w-full" />
                             <Skeleton className="h-[92px] w-full" />
                         </>
                     ) : displayedKeyAccounts.length === 0 ? (
                         <div className="md:col-span-3 p-6 border border-dashed rounded-lg bg-card/50 text-center text-sm text-muted-foreground">
                             No key accounts selected. Click <strong>Customize</strong> to pick which accounts to display here.
                         </div>
                     ) : (
                         displayedKeyAccounts.map(account => {
                             const balance = getBalance(account);
                             const unrealized = getUnrealizedIncomeForAccount(account);
                             const hasMonthActivity =
                                 !isFutureMonthSelected &&
                                 (accountsWithMonthTransactions.has(account.id) || Math.abs(balance) > 0.005);

                             let plannedTarget: number | null = null;
                             let plannedSourceLabel: string | null = null;
                             let spendingBudgetNote: { text: string; isOver: boolean } | null = null;

                             if (isWsPapClearingAccount(account.name)) {
                                 plannedTarget = wsPapClearingPlannedTotal;
                                 const parts = [
                                     `PA ${formatCurrency(totalPaChequing)}`,
                                     wsPapTransfersTotal > 0 ? `Transfers ${formatCurrency(wsPapTransfersTotal)}` : null,
                                     wsPapDebtAllocation > 0 ? `Debt ${formatCurrency(wsPapDebtAllocation)}` : null,
                                 ].filter(Boolean);
                                 plannedSourceLabel = parts.join(' • ');
                             } else if (isCcPapPaymentMethod(account.name)) {
                                 plannedTarget = totalPaCcPayments;
                                 plannedSourceLabel = `PA (CC) • ${ccPapRows.length} Monthly Budget ${ccPapRows.length === 1 ? 'item' : 'items'}`;
                             } else if (isWsSpendingAccount(account.name)) {
                                 plannedTarget = plannedWealthsimpleSpending;
                                 plannedSourceLabel = 'Left after Debt, PA, Transfers & Sinking Funds';
                                 if (wsSpendingBudgetedTotal > 0) {
                                     const diff = plannedWealthsimpleSpending - wsSpendingBudgetedTotal;
                                     spendingBudgetNote = {
                                         text:
                                             diff < -0.005
                                                 ? `Monthly Budget: ${formatCurrency(wsSpendingBudgetedTotal)} (Over by ${formatCurrency(Math.abs(diff))})`
                                                 : `Monthly Budget: ${formatCurrency(wsSpendingBudgetedTotal)} (${formatCurrency(diff)} buffer)`,
                                         isOver: diff < -0.005,
                                     };
                                 }
                             } else if (isWsSinkingFundsAccount(account.name) && Math.abs(balance) <= 0.005 && sinkingFundsItemsSavedTotal > 0) {
                                 plannedTarget = sinkingFundsItemsSavedTotal;
                                 plannedSourceLabel = 'Total Saved in Sinking Funds';
                             }

                             const usePlannedAsPrimary = plannedTarget !== null && !hasMonthActivity;
                             const showActualAndBook =
                                 !usePlannedAsPrimary &&
                                 (account.name === 'Libro Chequing' ||
                                     (account.type === 'Chequing' && unrealized > 0));

                             return (
                                 <Link key={account.id} href={`/accounts/${account.id}?from=budget`} className="block">
                                     <div className="p-4 border rounded-lg bg-card hover:bg-accent transition-colors flex flex-col justify-between shadow-sm h-full">
                                         <div className="flex items-center justify-between gap-2">
                                             <h4 className="text-muted-foreground text-sm font-medium truncate">{account.name}</h4>
                                             <span className="text-[11px] text-muted-foreground/80 shrink-0">
                                                 {usePlannedAsPrimary ? 'Planned' : account.type}
                                             </span>
                                         </div>
                                         {usePlannedAsPrimary && plannedTarget !== null ? (
                                             <div className="mt-2">
                                                 <p
                                                     className={cn(
                                                         'text-2xl font-bold',
                                                         plannedTarget < 0 ? 'text-destructive' : 'text-primary'
                                                     )}
                                                 >
                                                     {formatCurrency(plannedTarget)}
                                                 </p>
                                                 {plannedSourceLabel && (
                                                     <span className="text-[11px] text-muted-foreground block mt-0.5">
                                                         {plannedSourceLabel}
                                                     </span>
                                                 )}
                                                 {spendingBudgetNote && (
                                                     <span
                                                         className={cn(
                                                             'text-[11px] font-medium block mt-0.5',
                                                             spendingBudgetNote.isOver
                                                                 ? 'text-destructive'
                                                                 : 'text-emerald-600 dark:text-emerald-400'
                                                         )}
                                                     >
                                                         {spendingBudgetNote.text}
                                                     </span>
                                                 )}
                                             </div>
                                         ) : showActualAndBook ? (
                                             <div className="grid grid-cols-2 gap-4 mt-2">
                                                 <div>
                                                     <span className="text-xs text-muted-foreground block">Actual</span>
                                                     <span className="text-xl font-bold text-primary">{formatCurrency(balance)}</span>
                                                 </div>
                                                 <div>
                                                     <span className="text-xs text-muted-foreground block">Book</span>
                                                     <span className="text-xl font-bold text-primary">{formatCurrency(balance + unrealized)}</span>
                                                 </div>
                                             </div>
                                         ) : (
                                             <div className="mt-2">
                                                 <p className="text-2xl font-bold text-primary">{formatCurrency(balance)}</p>
                                                 {plannedTarget !== null && (
                                                     <span className="text-[11px] text-muted-foreground block mt-0.5">
                                                         Planned: {formatCurrency(plannedTarget)}
                                                     </span>
                                                 )}
                                                 {spendingBudgetNote && (
                                                     <span
                                                         className={cn(
                                                             'text-[11px] font-medium block mt-0.5',
                                                             spendingBudgetNote.isOver
                                                                 ? 'text-destructive'
                                                                 : 'text-emerald-600 dark:text-emerald-400'
                                                         )}
                                                     >
                                                         {spendingBudgetNote.text}
                                                     </span>
                                                 )}
                                             </div>
                                         )}
                                     </div>
                                 </Link>
                             );
                         })
                     )}
                 </div>
             </div>

             <CustomizeKeyAccountsDialog
                 open={isCustomizeOpen}
                 onOpenChange={setIsCustomizeOpen}
                 accounts={accounts}
                 selectedIds={activeKeyAccountIds}
                 defaultIds={defaultKeyAccountIds}
                 onSave={handleSaveKeyAccounts}
             />

              <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
                <TabsList className="grid w-full grid-cols-2 sm:grid-cols-6 bg-secondary/50 mb-6 no-print h-auto">
                    <TabsTrigger value="income" className="py-2"><Banknote className="mr-1.5 h-4 w-4"/>Income</TabsTrigger>
                    <TabsTrigger value="debt" className="py-2"><Wallet className="mr-1.5 h-4 w-4"/>Debt</TabsTrigger>
                    <TabsTrigger value="pa" className="py-2"><Clock className="mr-1.5 h-4 w-4"/>PA (Chequing)</TabsTrigger>
                    <TabsTrigger value="pa-cc" className="py-2"><CreditCard className="mr-1.5 h-4 w-4"/>PA (CC)</TabsTrigger>
                    <TabsTrigger value="transfers" className="py-2"><ArrowRightLeft className="mr-1.5 h-4 w-4"/>Transfers</TabsTrigger>
                    <TabsTrigger value="spending" className="py-2"><ShoppingBag className="mr-1.5 h-4 w-4"/>Spending</TabsTrigger>
                </TabsList>
                
                <TabsContent value="income">
                    <h3 className="text-2xl font-bold font-headline text-primary mb-6">Income</h3>
                    <IncomeTable month={selectedMonthString} onMutation={handleRefreshAll} />
                </TabsContent>
                <TabsContent value="debt">
                    <DebtPaymentsTable month={selectedMonthString} onMutation={handleRefreshAll} />
                </TabsContent>
                <TabsContent value="pa">
                    <PaPaymentsTable
                        month={selectedMonthString}
                        currentMonthTransfers={currentMonthTransfers}
                        nextMonthTransfers={nextMonthTransfers}
                        wsPapTotalPaChequing={totalPaChequing}
                        wsPapDebtAllocation={wsPapDebtAllocation}
                        onNavigateTab={setActiveTab}
                        onMutation={handleRefreshAll}
                    />
                </TabsContent>
                <TabsContent value="pa-cc">
                    <PaPaymentsCcTable month={selectedMonthString} onMutation={handleRefreshAll} />
                </TabsContent>
                <TabsContent value="transfers">
                    <h3 className="text-2xl font-bold font-headline text-primary mb-6">Transfers</h3>
                    <TransfersTable month={selectedMonthString} onMutation={handleRefreshAll} />
                </TabsContent>
                <TabsContent value="spending">
                    <SpendingBudgetTable
                        month={selectedMonthString}
                        availableForSpending={plannedWealthsimpleSpending}
                        onMutation={handleRefreshAll}
                    />
                </TabsContent>
            </Tabs>
        </div>
      </main>

      {selectedMonthString === format(new Date(), 'yyyy-MM') && (
        <PendingPaymentsModal
          budgetItems={budgetItems.filter(i => i.type !== 'Pre-Authorized Payments')}
          onMarkPaid={async (id) => {
            await toggleBudgetItemCompleted(id, false);
          }}
          onSkip={deleteBudgetItem}
          onClose={fetchBudgetItems}
        />
      )}
    </div>
  );
}
