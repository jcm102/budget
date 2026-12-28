'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { ArrowUpDown, ExternalLink, Info, Pencil, ShoppingBag } from 'lucide-react';
import type { BudgetSubItem, Category, MonthlyBudgetItem, Transaction } from '@/types';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useMonthlyBudget } from '@/app/monthly-budget/hooks/use-monthly-budget';
import { useTransactions } from '@/app/monthly-budget/hooks/use-transactions';
import { BudgetBreakdownForm } from '@/app/monthly-budget/components/budget-breakdown-form';
import { useToast } from '@/hooks/use-toast';

export const WS_SPENDING_ACCOUNT_NAME = 'Wealthsimple Spending';
export const WS_PAP_CLEARING_ACCOUNT_NAME = 'Wealthsimple PAP/Clearing Acct.';
const SINKING_FUNDS_CATEGORY_ID = 'KbWSJVpQRZBOTmu8HxjI';
const DEBT_CATEGORY_NAMES = new Set(['credit cards', 'loans', 'line of credit']);

export function isWsSpendingPaymentMethod(paymentMethod?: string | null): boolean {
  return (paymentMethod || '').trim().toLowerCase() === WS_SPENDING_ACCOUNT_NAME.toLowerCase();
}

export function isWsPapClearingPaymentMethod(paymentMethod?: string | null): boolean {
  const n = (paymentMethod || '').trim().toLowerCase();
  return n === 'wealthsimple pap/clearing acct.' || n === 'wealthsimple pap/clearing acct';
}

export interface MonthlyAccountBudgetRow {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
  parentName: string | null;
  paymentMethod: string;
  budgeted: number;
  actualSpent: number;
  remaining: number;
  isSubItem: boolean;
  isWorksheet: boolean;
  recurring: boolean;
  paymentDate?: string | null;
  notes?: string;
  categoryObj: Category;
  budgetItemObj: MonthlyBudgetItem | null;
}

export function computeMonthlyBudgetRowsByMatcher(
  categories: Category[],
  monthlyBudgetItems: any[],
  transactions: Transaction[],
  matcher: (effectivePaymentMethod: string, ctx: { category: Category; sub?: BudgetSubItem }) => boolean
): MonthlyAccountBudgetRow[] {
  const parentIdsWithChildren = new Set<string>();
  categories.forEach(c => {
    if (c.parentId && c.parentId !== 'null' && c.parentId !== 'undefined') {
      parentIdsWithChildren.add(c.parentId);
    }
  });

  const catById = new Map<string, Category>();
  categories.forEach(c => catById.set(c.id, c));

  const resolveCategoryPaymentMethod = (cat: Category): string => {
    let current: Category | undefined = cat;
    let guard = 0;
    while (current && guard < 10) {
      if (current.paymentMethod && current.paymentMethod !== 'none' && current.paymentMethod !== 'undefined') {
        return current.paymentMethod;
      }
      current = current.parentId ? catById.get(current.parentId) : undefined;
      guard++;
    }
    return '';
  };

  const result: MonthlyAccountBudgetRow[] = [];

  for (const cat of categories) {
    if (parentIdsWithChildren.has(cat.id)) continue;

    const parentCat = cat.parentId ? catById.get(cat.parentId) : undefined;
    const budgetItem =
      monthlyBudgetItems.find(
        item => item.categoryId === cat.id || item.category === cat.name
      ) || null;
    const catPm = resolveCategoryPaymentMethod(cat);
    const breakdown: BudgetSubItem[] = Array.isArray(budgetItem?.breakdown)
      ? budgetItem.breakdown
      : [];

    if (breakdown.length > 0) {
      for (const sub of breakdown) {
        const effectivePm =
          sub.paymentMethod && sub.paymentMethod !== 'none' && sub.paymentMethod !== 'undefined'
            ? sub.paymentMethod
            : catPm;

        if (!matcher(effectivePm, { category: cat, sub })) continue;

        const matchingTxs = transactions.filter(tx =>
          tx.splits?.some(
            split => split.categoryId === cat.id && split.budgetItemName === sub.name
          )
        );

        const actualSpent = matchingTxs.reduce((sum, tx) => {
          const splitTotal = tx.splits
            .filter(split => split.categoryId === cat.id && split.budgetItemName === sub.name)
            .reduce((s, split) => s + split.amount, 0);
          return sum + splitTotal;
        }, 0);

        const budgeted = Number(sub.amount) || 0;
        if (budgeted <= 0 && actualSpent <= 0) continue;

        result.push({
          id: `${cat.id}::${sub.name}`,
          name: sub.name === 'Default' ? cat.name : sub.name,
          categoryId: cat.id,
          categoryName: cat.name,
          parentName: parentCat?.name || null,
          paymentMethod: effectivePm || 'Unassigned',
          budgeted,
          actualSpent,
          remaining: budgeted - actualSpent,
          isSubItem: true,
          isWorksheet: Boolean(sub.isWorksheet),
          recurring: sub.recurring ?? true,
          paymentDate: sub.paymentDate || null,
          notes: sub.notes,
          categoryObj: cat,
          budgetItemObj: budgetItem,
        });
      }
    } else {
      if (!matcher(catPm, { category: cat })) continue;
      const budgeted = Number(budgetItem?.budgeted ?? budgetItem?.amount ?? 0) || 0;
      const matchingTxs = transactions.filter(tx =>
        tx.splits?.some(split => split.categoryId === cat.id)
      );
      const actualSpent = matchingTxs.reduce((sum, tx) => {
        const splitTotal = tx.splits
          .filter(split => split.categoryId === cat.id)
          .reduce((s, split) => s + split.amount, 0);
        return sum + splitTotal;
      }, 0);

      if (budgeted <= 0 && actualSpent <= 0) continue;

      result.push({
        id: cat.id,
        name: cat.name,
        categoryId: cat.id,
        categoryName: cat.name,
        parentName: parentCat?.name || null,
        paymentMethod: catPm || 'Unassigned',
        budgeted,
        actualSpent,
        remaining: budgeted - actualSpent,
        isSubItem: false,
        isWorksheet: false,
        recurring: true,
        categoryObj: cat,
        budgetItemObj: budgetItem,
      });
    }
  }

  return result;
}

export function computeSpendingBudgetRows(
  categories: Category[],
  monthlyBudgetItems: any[],
  transactions: Transaction[],
  scope: 'ws-spending' | 'all-everyday' = 'ws-spending'
): MonthlyAccountBudgetRow[] {
  return computeMonthlyBudgetRowsByMatcher(categories, monthlyBudgetItems, transactions, (pm, { category, sub }) => {
    if (scope === 'ws-spending') {
      return isWsSpendingPaymentMethod(pm);
    }
    // All everyday non-PA / non-debt / non-sinking-fund categories
    if (category.id === SINKING_FUNDS_CATEGORY_ID) return false;
    if (sub?.isWorksheet || DEBT_CATEGORY_NAMES.has(category.name.trim().toLowerCase())) return false;
    const normalizedPm = pm.trim().toLowerCase();
    if (normalizedPm === 'wealthsimple (cc pap)' || isWsPapClearingPaymentMethod(pm)) return false;
    return true;
  });
}

type SortKey = 'name' | 'categoryName' | 'paymentMethod' | 'budgeted' | 'actualSpent' | 'remaining';

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);

function formatLocalMonthDay(dateStr: string): string {
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length !== 3) return dateStr;
  const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  return format(d, 'MMM d');
}

export function SpendingBudgetTable({
  month,
  availableForSpending,
  onMutation,
}: {
  month: string;
  availableForSpending: number;
  onMutation?: () => void;
}) {
  const {
    budgetItems: monthlyBudgetItems,
    categories,
    isLoading: isLoadingBudget,
    updateBudgetItemWithBreakdown,
  } = useMonthlyBudget(month);
  const {
    transactions,
    accounts,
    isLoading: isLoadingTransactions,
  } = useTransactions(month);
  const { toast } = useToast();

  const [scope, setScope] = useState<'ws-spending' | 'all-everyday'>('ws-spending');
  const [sortConfig, setSortConfig] = useState<{
    key: SortKey;
    direction: 'ascending' | 'descending';
  }>({ key: 'categoryName', direction: 'ascending' });
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [isBreakdownOpen, setIsBreakdownOpen] = useState(false);

  const wsSpendingRows = useMemo(
    () => computeSpendingBudgetRows(categories, monthlyBudgetItems, transactions, 'ws-spending'),
    [categories, monthlyBudgetItems, transactions]
  );

  const displayRows = useMemo(
    () =>
      scope === 'ws-spending'
        ? wsSpendingRows
        : computeSpendingBudgetRows(categories, monthlyBudgetItems, transactions, 'all-everyday'),
    [scope, wsSpendingRows, categories, monthlyBudgetItems, transactions]
  );

  const sortedRows = useMemo(() => {
    const copy = [...displayRows];
    copy.sort((a, b) => {
      const aVal = a[sortConfig.key];
      const bVal = b[sortConfig.key];
      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortConfig.direction === 'ascending'
          ? aVal.localeCompare(bVal)
          : bVal.localeCompare(aVal);
      }
      if (aVal < bVal) return sortConfig.direction === 'ascending' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'ascending' ? 1 : -1;
      return 0;
    });
    return copy;
  }, [displayRows, sortConfig]);

  const requestSort = (key: SortKey) => {
    setSortConfig(prev =>
      prev.key === key && prev.direction === 'ascending'
        ? { key, direction: 'descending' }
        : { key, direction: 'ascending' }
    );
  };

  const totals = useMemo(() => {
    return displayRows.reduce(
      (acc, r) => {
        acc.budgeted += r.budgeted;
        acc.actualSpent += r.actualSpent;
        acc.remaining += r.remaining;
        return acc;
      },
      { budgeted: 0, actualSpent: 0, remaining: 0 }
    );
  }, [displayRows]);

  const wsSpendingBudgetedTotal = useMemo(
    () => wsSpendingRows.reduce((sum, r) => sum + r.budgeted, 0),
    [wsSpendingRows]
  );

  const unallocatedSpending = availableForSpending - totals.budgeted;

  const handleOpenEdit = (row: MonthlyAccountBudgetRow) => {
    setEditingCategory(row.categoryObj);
    setIsBreakdownOpen(true);
  };

  const handleSaveBreakdown = async (categoryId: string, breakdown: BudgetSubItem[]) => {
    try {
      await updateBudgetItemWithBreakdown(categoryId, breakdown);
      onMutation?.();
      toast({
        title: 'Budget updated',
        description: 'Your Monthly Budget breakdown has been saved.',
      });
    } catch (error) {
      console.error('Failed to update breakdown:', error);
      toast({
        title: 'Error',
        description: 'Failed to update the budget breakdown.',
        variant: 'destructive',
      });
    }
  };

  const selectedBudgetItem = editingCategory
    ? monthlyBudgetItems.find(
        b => b.categoryId === editingCategory.id || b.category === editingCategory.name
      ) || null
    : null;

  const isLoading = isLoadingBudget || isLoadingTransactions;

  const SortHeader = ({
    column,
    label,
    className,
  }: {
    column: SortKey;
    label: string;
    className?: string;
  }) => {
    const isSorted = sortConfig.key === column;
    return (
      <TableHead className={className}>
        <Button
          variant="ghost"
          size="sm"
          className={cn('-ml-3 h-8', className?.includes('text-right') && 'ml-0 -mr-3')}
          onClick={() => requestSort(column)}
        >
          {label}
          <ArrowUpDown
            className={cn(
              'ml-1.5 h-3.5 w-3.5 transition-opacity',
              isSorted ? 'opacity-100' : 'opacity-30'
            )}
          />
        </Button>
      </TableHead>
    );
  };

  return (
    <>
      <BudgetBreakdownForm
        open={isBreakdownOpen}
        onOpenChange={(open) => {
          setIsBreakdownOpen(open);
          if (!open) setEditingCategory(null);
        }}
        onSave={handleSaveBreakdown}
        category={editingCategory}
        budgetItem={selectedBudgetItem}
        accounts={accounts}
      />

      <div className="flex flex-wrap justify-between items-center mb-4 gap-3 no-print">
        <div className="flex items-center gap-2">
          <h3 className="text-2xl font-bold font-headline text-primary flex items-center gap-2">
            <ShoppingBag className="h-5 w-5" />
            Spending (Monthly Budget)
          </h3>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-muted-foreground hover:text-foreground"
              >
                <Info className="h-4 w-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80">
              <p className="text-sm">
                Connects your <strong>Monthly Budget</strong> everyday spending categories directly
                to the cash left over for <strong>{WS_SPENDING_ACCOUNT_NAME}</strong> after Debt,
                PA Payments, Transfers, and Sinking Funds.
              </p>
            </PopoverContent>
          </Popover>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center border rounded-md p-0.5 bg-secondary/40 text-xs">
            <Button
              type="button"
              size="sm"
              variant={scope === 'ws-spending' ? 'default' : 'ghost'}
              className="h-7 px-2.5 text-xs"
              onClick={() => setScope('ws-spending')}
            >
              Wealthsimple Spending ({wsSpendingRows.length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={scope === 'all-everyday' ? 'default' : 'ghost'}
              className="h-7 px-2.5 text-xs"
              onClick={() => setScope('all-everyday')}
            >
              All Everyday Categories
            </Button>
          </div>
          <Button asChild variant="outline" size="sm" className="h-8 text-xs">
            <Link href="/monthly-budget">
              Open Monthly Budget
              <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </div>

      {/* Spending Reconciliation Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <div className="p-3.5 border rounded-lg bg-card">
          <span className="text-xs text-muted-foreground block">Available for Spending</span>
          <span
            className={cn(
              'text-xl font-bold block mt-0.5',
              availableForSpending < 0 ? 'text-destructive' : 'text-primary'
            )}
          >
            {formatCurrency(availableForSpending)}
          </span>
          <span className="text-[11px] text-muted-foreground">From Budget Overview plan</span>
        </div>
        <div className="p-3.5 border rounded-lg bg-card">
          <span className="text-xs text-muted-foreground block">
            {scope === 'ws-spending' ? 'Budgeted (WS Spending)' : 'Budgeted (All Everyday)'}
          </span>
          <span className="text-xl font-bold block mt-0.5">{formatCurrency(totals.budgeted)}</span>
          <span className="text-[11px] text-muted-foreground">
            {displayRows.length} {displayRows.length === 1 ? 'item' : 'items'} in Monthly Budget
            {scope === 'all-everyday' && wsSpendingBudgetedTotal !== totals.budgeted
              ? ` (${formatCurrency(wsSpendingBudgetedTotal)} WS Spending)`
              : ''}
          </span>
        </div>
        <div className="p-3.5 border rounded-lg bg-card">
          <span className="text-xs text-muted-foreground block">
            {unallocatedSpending < -0.005 ? 'Over Spending Plan' : 'Buffer / Unallocated'}
          </span>
          <span
            className={cn(
              'text-xl font-bold block mt-0.5',
              unallocatedSpending < -0.005
                ? 'text-destructive'
                : 'text-emerald-600 dark:text-emerald-400'
            )}
          >
            {unallocatedSpending < -0.005
              ? `-${formatCurrency(Math.abs(unallocatedSpending))}`
              : formatCurrency(unallocatedSpending)}
          </span>
          <span className="text-[11px] text-muted-foreground">Available minus Monthly Budget</span>
        </div>
        <div className="p-3.5 border rounded-lg bg-card">
          <span className="text-xs text-muted-foreground block">Spent / Remaining</span>
          <div className="flex items-baseline gap-2 mt-0.5">
            <span className="text-xl font-bold">{formatCurrency(totals.actualSpent)}</span>
            <span
              className={cn(
                'text-xs font-semibold',
                totals.remaining < 0 ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'
              )}
            >
              ({formatCurrency(totals.remaining)} left)
            </span>
          </div>
          <span className="text-[11px] text-muted-foreground">Actual ledger spending this month</span>
        </div>
      </div>

      <div className="rounded-lg border bg-card text-card-foreground shadow-sm">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <SortHeader column="name" label="Item" />
                <SortHeader column="categoryName" label="Category" />
                {scope === 'all-everyday' && <SortHeader column="paymentMethod" label="Account" />}
                <SortHeader column="budgeted" label="Planned" className="text-right" />
                <SortHeader column="actualSpent" label="Spent" className="text-right" />
                <SortHeader column="remaining" label="Remaining" className="text-right" />
                <TableHead className="w-[70px] text-right no-print">Edit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <TableRow key={`spending-skeleton-${i}`}>
                    <TableCell colSpan={scope === 'all-everyday' ? 7 : 6}>
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : sortedRows.length > 0 ? (
                sortedRows.map(row => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <div className="font-medium">{row.name}</div>
                      {(row.paymentDate || row.notes) && (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5 flex-wrap">
                          {row.paymentDate && (
                            <span className="font-medium text-foreground/75">
                              {formatLocalMonthDay(row.paymentDate)}
                            </span>
                          )}
                          {row.notes && (
                            <span className="line-clamp-1 max-w-[240px]">
                              {row.paymentDate ? `• ${row.notes}` : row.notes}
                            </span>
                          )}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span>
                          {row.parentName
                            ? `${row.parentName} › ${row.categoryName}`
                            : row.categoryName}
                        </span>
                        {!row.recurring && (
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                            One-Time
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    {scope === 'all-everyday' && (
                      <TableCell>
                        <Badge variant="secondary" className="text-[11px] font-normal">
                          {row.paymentMethod}
                        </Badge>
                      </TableCell>
                    )}
                    <TableCell className="text-right font-medium">
                      {formatCurrency(row.budgeted)}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {formatCurrency(row.actualSpent)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        'text-right font-medium',
                        row.remaining < 0 ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'
                      )}
                    >
                      {formatCurrency(row.remaining)}
                    </TableCell>
                    <TableCell className="text-right no-print">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        title={`Edit ${row.categoryName} in Monthly Budget`}
                        onClick={() => handleOpenEdit(row)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell
                    colSpan={scope === 'all-everyday' ? 7 : 6}
                    className="h-24 text-center text-muted-foreground"
                  >
                    {scope === 'ws-spending' ? (
                      <>
                        No Monthly Budget items assigned to <strong>{WS_SPENDING_ACCOUNT_NAME}</strong> yet.
                        Switch to <strong>All Everyday Categories</strong> above or assign payment accounts in{' '}
                        <Link href="/monthly-budget" className="text-primary underline">
                          Monthly Budget
                        </Link>.
                      </>
                    ) : (
                      'No everyday spending categories budgeted for this month yet.'
                    )}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
            {sortedRows.length > 0 && (
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={scope === 'all-everyday' ? 3 : 2} className="font-semibold text-right">
                    Totals
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatCurrency(totals.budgeted)}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatCurrency(totals.actualSpent)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      'text-right font-bold',
                      totals.remaining < 0 ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'
                    )}
                  >
                    {formatCurrency(totals.remaining)}
                  </TableCell>
                  <TableCell className="no-print" />
                </TableRow>
              </TableFooter>
            )}
          </Table>
        </div>
      </div>
    </>
  );
}
