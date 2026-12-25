'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { RefreshCw, Printer, Banknote, Wallet, Clock, ArrowRightLeft, ChevronLeft, ChevronRight, SlidersHorizontal, CreditCard } from 'lucide-react';
import { useBudget } from '@/app/budget/hooks/use-budget';
import { useState, useMemo, useEffect, useCallback } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { IncomeTable } from '@/app/budget/components/income-table';
import { PaPaymentsTable } from '@/app/budget/components/pa-payments-table';
import { PaPaymentsCcTable, computeCcPapRows, isCcPapPaymentMethod } from '@/app/budget/components/pa-payments-cc-table';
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
import * as SettingsService from '@/services/settings-service';
import * as DebtService from '@/app/debt/services/debt-service';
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

export default function BudgetPage() {
  const [selectedMonthString, setSelectedMonthString] = useState(() => format(new Date(), 'yyyy-MM'));
  const [activeTab, setActiveTab] = useState('income');
  const { budgetItems, updateBudgetItem, deleteBudgetItem, toggleBudgetItemCompleted, isLoading, fetchBudgetItems } = useBudget(selectedMonthString);
  const { accounts, isLoading: isLoadingAccounts } = useAccountDetails();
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

  const loadDebtPlanBudget = useCallback(async () => {
    try {
      const settings = await DebtService.getPlanSettings();
      setAvailableDebtBudget(settings.totalMonthlyPayment || 0);
    } catch (error) {
      console.error('Failed to load debt plan settings:', error);
    }
  }, []);

  useEffect(() => {
    loadDebtPlanBudget();
  }, [loadDebtPlanBudget]);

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
    loadDebtPlanBudget();
  }, [fetchBudgetItems, fetchTransactions, loadDebtPlanBudget]);

  const currentMonthIncomeItems = budgetItems.filter(i => i.type === 'Income' && !i.isNextMonthView);
  const totalIncome = currentMonthIncomeItems.reduce((acc, i) => acc + i.amount, 0);
  const totalReceivedIncome = currentMonthIncomeItems
    .filter(i => i.completed)
    .reduce((acc, i) => acc + i.amount, 0);
  const totalDebtPayments = budgetItems.filter(i => i.type === 'Debt Payments' && !i.isNextMonthView).reduce((acc, i) => acc + i.amount, 0);
  const totalTransfers = budgetItems.filter(i => i.type === 'Transfers' && !i.isNextMonthView).reduce((acc, i) => acc + i.amount, 0);

  const remainingPAPayments = useMemo(() => {
    const catById = new Map(budgetCategories.map(c => [c.id, c]));
    const isLinkedToCcPap = (categoryId?: string | null) => {
      if (!categoryId) return false;
      let current = catById.get(categoryId);
      let guard = 0;
      while (current && guard < 10) {
        if (current.paymentMethod && current.paymentMethod !== 'none' && current.paymentMethod !== 'undefined') {
          return isCcPapPaymentMethod(current.paymentMethod);
        }
        current = current.parentId ? catById.get(current.parentId) : undefined;
        guard++;
      }
      return false;
    };

    return budgetItems
      .filter(
        i =>
          i.type === 'Pre-Authorized Payments' &&
          !i.completed &&
          !i.isNextMonthView &&
          !isLinkedToCcPap(i.budgetCategoryId)
      )
      .reduce((acc, i) => acc + i.amount, 0);
  }, [budgetItems, budgetCategories]);

  const remainingPaCcPayments = useMemo(() => {
    const ccRows = computeCcPapRows(budgetCategories, monthlyBudgetItems, monthTransactions);
    return ccRows.reduce((acc, row) => acc + row.remaining, 0);
  }, [budgetCategories, monthlyBudgetItems, monthTransactions]);

  const effectiveDebtAllocation = availableDebtBudget > 0 ? availableDebtBudget : totalDebtPayments;

  const plannedWealthsimpleSpending = useMemo(() => {
    return (
      totalIncome -
      effectiveDebtAllocation -
      remainingPAPayments -
      remainingPaCcPayments -
      totalTransfers
    );
  }, [totalIncome, effectiveDebtAllocation, remainingPAPayments, remainingPaCcPayments, totalTransfers]);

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
    Array.from({ length: 5 }).map((_, i) => (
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

        <div className="flex gap-2">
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
             <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
                {isLoading || isLoadingMonthlyBudget || isLoadingTransactions ? renderSummarySkeleton() : (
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
                            <div className="grid grid-cols-2 gap-2 mt-1.5">
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Available</span>
                                    <span className="text-lg font-semibold leading-tight block">{formatCurrency(availableDebtBudget)}</span>
                                </div>
                                <div>
                                    <span className="text-[11px] text-muted-foreground block">Planned</span>
                                    <span className="text-lg font-semibold leading-tight block">{formatCurrency(totalDebtPayments)}</span>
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
                            <h4 className="text-sm text-muted-foreground">Remaining PA (Chequing)</h4>
                            <p className="text-2xl font-semibold mt-1">{formatCurrency(remainingPAPayments)}</p>
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('pa-cc')}
                            className={cn(
                                'p-4 border rounded-lg bg-card text-left transition-colors hover:bg-accent/50',
                                activeTab === 'pa-cc' && 'border-primary/60 ring-1 ring-primary/20'
                            )}
                        >
                            <h4 className="text-sm text-muted-foreground">Remaining PA (CC)</h4>
                            <p className="text-2xl font-semibold mt-1">{formatCurrency(remainingPaCcPayments)}</p>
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
                            <p className="text-2xl font-semibold mt-1">{formatCurrency(totalTransfers)}</p>
                        </button>
                    </>
                )}
            </div>

             <div className="mb-8">
                 <div className="flex items-center justify-between mb-3">
                     <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Key Account Balances</h3>
                     <Button
                         type="button"
                         variant="ghost"
                         size="sm"
                         className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground no-print"
                         onClick={() => setIsCustomizeOpen(true)}
                     >
                         <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />
                         Customize
                     </Button>
                 </div>
                 <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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

                             if (isWsPapClearingAccount(account.name)) {
                                 plannedTarget = remainingPAPayments;
                                 plannedSourceLabel = 'Remaining PA (Chequing)';
                             } else if (isCcPapPaymentMethod(account.name)) {
                                 plannedTarget = remainingPaCcPayments;
                                 plannedSourceLabel = 'Remaining PA (CC)';
                             } else if (isWsSpendingAccount(account.name)) {
                                 plannedTarget = plannedWealthsimpleSpending;
                                 plannedSourceLabel = 'Left after Debt, PA & Transfers';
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
                <TabsList className="grid w-full grid-cols-2 sm:grid-cols-5 bg-secondary/50 mb-6 no-print h-auto">
                    <TabsTrigger value="income" className="py-2"><Banknote className="mr-2 h-4 w-4"/>Income</TabsTrigger>
                    <TabsTrigger value="debt" className="py-2"><Wallet className="mr-2 h-4 w-4"/>Debt Payments</TabsTrigger>
                    <TabsTrigger value="pa" className="py-2"><Clock className="mr-2 h-4 w-4"/>PA Payments (Chequing)</TabsTrigger>
                    <TabsTrigger value="pa-cc" className="py-2"><CreditCard className="mr-2 h-4 w-4"/>PA Payments CC</TabsTrigger>
                    <TabsTrigger value="transfers" className="py-2"><ArrowRightLeft className="mr-2 h-4 w-4"/>Transfers</TabsTrigger>
                </TabsList>
                
                <TabsContent value="income">
                    <h3 className="text-2xl font-bold font-headline text-primary mb-6">Income</h3>
                    <IncomeTable month={selectedMonthString} onMutation={handleRefreshAll} />
                </TabsContent>
                <TabsContent value="debt">
                    <DebtPaymentsTable month={selectedMonthString} onMutation={handleRefreshAll} />
                </TabsContent>
                <TabsContent value="pa">
                    <PaPaymentsTable month={selectedMonthString} onMutation={handleRefreshAll} />
                </TabsContent>
                <TabsContent value="pa-cc">
                    <PaPaymentsCcTable month={selectedMonthString} onMutation={handleRefreshAll} />
                </TabsContent>
                <TabsContent value="transfers">
                    <h3 className="text-2xl font-bold font-headline text-primary mb-6">Transfers</h3>
                    <TransfersTable month={selectedMonthString} onMutation={handleRefreshAll} />
                </TabsContent>
            </Tabs>
        </div>
      </main>

      {selectedMonthString === format(new Date(), 'yyyy-MM') && (
        <PendingPaymentsModal
          budgetItems={budgetItems}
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
