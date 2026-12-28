'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { format, parse, addMonths } from 'date-fns';
import { ArrowUpDown, CreditCard, ExternalLink, Info, Pencil } from 'lucide-react';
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
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn, generateUUID } from '@/lib/utils';
import { useMonthlyBudget } from '@/app/monthly-budget/hooks/use-monthly-budget';
import { useTransactions } from '@/app/monthly-budget/hooks/use-transactions';
import { BudgetBreakdownForm } from '@/app/monthly-budget/components/budget-breakdown-form';
import { useToast } from '@/hooks/use-toast';

export const CC_PAP_ACCOUNT_NAME = 'Wealthsimple (CC PAP)';

export function isCcPapPaymentMethod(paymentMethod?: string | null): boolean {
  return (paymentMethod || '').trim().toLowerCase() === CC_PAP_ACCOUNT_NAME.toLowerCase();
}

export interface CcPapRow {
  id: string;
  name: string;
  rawSubName?: string;
  categoryId: string;
  categoryName: string;
  parentName: string | null;
  budgeted: number;
  actualSpent: number;
  remaining: number;
  isPaid: boolean;
  isSubItem: boolean;
  recurring: boolean;
  paymentDate?: string | null;
  notes?: string;
  categoryObj: Category;
  budgetItemObj: MonthlyBudgetItem | null;
  matchingTransactions: Transaction[];
}

export function computeCcPapRows(
  categories: Category[],
  monthlyBudgetItems: any[],
  transactions: Transaction[]
): CcPapRow[] {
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

  const result: CcPapRow[] = [];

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

        if (!isCcPapPaymentMethod(effectivePm)) continue;

        const isDefaultSub = sub.name === 'Default';
        const displayName = isDefaultSub ? cat.name : sub.name;

        const matchesSplit = (split: any) => {
          if (split.categoryId !== cat.id) return false;
          if (isDefaultSub) {
            return (
              split.budgetItemName === 'Default' ||
              !split.budgetItemName ||
              split.budgetItemName === cat.name
            );
          }
          return split.budgetItemName === sub.name;
        };

        const matchingTxs = transactions.filter(tx => tx.splits?.some(matchesSplit));

        const actualSpent = matchingTxs.reduce((sum, tx) => {
          const splitTotal = tx.splits
            .filter(matchesSplit)
            .reduce((s, split) => s + split.amount, 0);
          return sum + splitTotal;
        }, 0);

        const budgeted = Number(sub.amount) || 0;
        const remaining = Math.max(0, budgeted - actualSpent);
        const isPaid = budgeted > 0 ? actualSpent >= budgeted - 0.005 : matchingTxs.length > 0;

        result.push({
          id: `${cat.id}::${sub.name}`,
          name: displayName,
          rawSubName: sub.name,
          categoryId: cat.id,
          categoryName: cat.name,
          parentName: parentCat?.name || null,
          budgeted,
          actualSpent,
          remaining,
          isPaid,
          isSubItem: true,
          recurring: sub.recurring ?? true,
          paymentDate: sub.paymentDate || null,
          notes: sub.notes,
          categoryObj: cat,
          budgetItemObj: budgetItem,
          matchingTransactions: matchingTxs,
        });
      }
    } else {
      if (!isCcPapPaymentMethod(catPm)) continue;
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

      const remaining = Math.max(0, budgeted - actualSpent);
      const isPaid = budgeted > 0 ? actualSpent >= budgeted - 0.005 : matchingTxs.length > 0;

      result.push({
        id: cat.id,
        name: cat.name,
        categoryId: cat.id,
        categoryName: cat.name,
        parentName: parentCat?.name || null,
        budgeted,
        actualSpent,
        remaining,
        isPaid,
        isSubItem: false,
        recurring: true,
        categoryObj: cat,
        budgetItemObj: budgetItem,
        matchingTransactions: matchingTxs,
      });
    }
  }

  return result;
}

type SortKey = 'name' | 'categoryName' | 'budgeted' | 'actualSpent' | 'remaining';

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);

function CcPapMonthTable({
  month,
  onMutation,
}: {
  month: string;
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
    addTransaction,
    deleteTransaction,
    isLoading: isLoadingTransactions,
  } = useTransactions(month);
  const { toast } = useToast();

  const [sortConfig, setSortConfig] = useState<{
    key: SortKey;
    direction: 'ascending' | 'descending';
  }>({ key: 'name', direction: 'ascending' });
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [isBreakdownOpen, setIsBreakdownOpen] = useState(false);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);

  const ccPapAccount = useMemo(
    () => accounts.find(a => isCcPapPaymentMethod(a.name)),
    [accounts]
  );

  const rows = useMemo<CcPapRow[]>(
    () => computeCcPapRows(categories, monthlyBudgetItems, transactions),
    [categories, monthlyBudgetItems, transactions]
  );

  const sortedRows = useMemo(() => {
    const copy = [...rows];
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
  }, [rows, sortConfig]);

  const requestSort = (key: SortKey) => {
    setSortConfig(prev =>
      prev.key === key && prev.direction === 'ascending'
        ? { key, direction: 'descending' }
        : { key, direction: 'ascending' }
    );
  };

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => {
        acc.budgeted += r.budgeted;
        acc.actualSpent += r.actualSpent;
        acc.remaining += r.remaining;
        return acc;
      },
      { budgeted: 0, actualSpent: 0, remaining: 0 }
    );
  }, [rows]);

  const handleTogglePaid = async (row: CcPapRow) => {
    if (busyRowId) return;
    try {
      setBusyRowId(row.id);

      if (!row.isPaid) {
        const amountToLog = row.remaining > 0 ? row.remaining : row.budgeted;
        if (amountToLog <= 0) return;

        const todayMonth = format(new Date(), 'yyyy-MM');
        const txDate = month === todayMonth ? format(new Date(), 'yyyy-MM-dd') : `${month}-01`;

        await addTransaction({
          description: row.name,
          amount: Math.round(amountToLog * 100) / 100,
          date: txDate,
          sourceAccountId: ccPapAccount?.id,
          splits: [
            {
              id: generateUUID(),
              type: 'expense',
              amount: Math.round(amountToLog * 100) / 100,
              categoryId: row.categoryId,
              budgetItemName: row.isSubItem ? row.rawSubName : undefined,
            },
          ],
        });
        onMutation?.();
        toast({
          title: 'Marked as paid',
          description: `Logged ${formatCurrency(amountToLog)} for ${row.name} on ${CC_PAP_ACCOUNT_NAME}.`,
        });
      } else {
        if (row.matchingTransactions.length === 1) {
          const tx = row.matchingTransactions[0];
          await deleteTransaction(tx.id, tx.sourceAccountId);
          onMutation?.();
          toast({
            title: 'Payment unchecked',
            description: `Removed the logged transaction for ${row.name}.`,
          });
        } else {
          toast({
            title: 'Multiple transactions found',
            description: `Manage the individual transactions for ${row.name} in the Transaction Ledger.`,
          });
        }
      }
    } catch (error) {
      console.error('Failed to toggle CC PAP payment:', error);
      toast({
        title: 'Error',
        description: 'Could not update payment status.',
        variant: 'destructive',
      });
    } finally {
      setBusyRowId(null);
    }
  };

  const handleOpenEdit = (row: CcPapRow) => {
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

      <div className="rounded-lg border bg-card text-card-foreground shadow-sm">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[50px]">Paid</TableHead>
                <SortHeader column="name" label="Description" />
                <SortHeader column="categoryName" label="Category" />
                <SortHeader column="budgeted" label="Budgeted" className="text-right" />
                <SortHeader column="actualSpent" label="Paid" className="text-right" />
                <SortHeader column="remaining" label="Remaining" className="text-right" />
                <TableHead className="w-[70px] text-right no-print">Edit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <TableRow key={`cc-pap-skeleton-${i}`}>
                    <TableCell colSpan={7}>
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : sortedRows.length > 0 ? (
                sortedRows.map(row => (
                  <TableRow
                    key={row.id}
                    data-state={row.isPaid ? 'completed' : ''}
                    className={cn(row.isPaid && 'bg-accent/30 text-muted-foreground')}
                  >
                    <TableCell>
                      <Checkbox
                        checked={row.isPaid}
                        disabled={busyRowId === row.id}
                        onCheckedChange={() => handleTogglePaid(row)}
                        aria-label={`Mark ${row.name} as paid`}
                      />
                    </TableCell>
                    <TableCell>
                      <div className={cn('font-medium', row.isPaid && 'line-through')}>
                        {row.name}
                      </div>
                      {(row.paymentDate || row.notes) && (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5 flex-wrap">
                          {row.paymentDate && (
                            <span className="font-medium text-foreground/75">
                              Due {(() => {
                                const parts = row.paymentDate.split('T')[0].split('-');
                                if (parts.length !== 3) return row.paymentDate;
                                const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
                                return format(d, 'MMM d');
                              })()}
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
                    <TableCell className="text-right font-medium">
                      {formatCurrency(row.budgeted)}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {formatCurrency(row.actualSpent)}
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {formatCurrency(row.remaining)}
                    </TableCell>
                    <TableCell className="text-right no-print">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        title={`Edit ${row.categoryName} budget breakdown`}
                        onClick={() => handleOpenEdit(row)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                    No budget items assigned to <strong>{CC_PAP_ACCOUNT_NAME}</strong> for this month.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
            {sortedRows.length > 0 && (
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={3} className="font-semibold text-right">
                    Totals
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatCurrency(totals.budgeted)}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatCurrency(totals.actualSpent)}
                  </TableCell>
                  <TableCell className="text-right font-bold">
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

export function PaPaymentsCcTable({
  month,
  onMutation,
}: {
  month: string;
  onMutation?: () => void;
}) {
  const baseDate = parse(month + '-01', 'yyyy-MM-dd', new Date());
  const currentMonthLabel = format(baseDate, 'MMMM');
  const nextMonthDate = addMonths(baseDate, 1);
  const nextMonthString = format(nextMonthDate, 'yyyy-MM');
  const nextMonthLabel = format(nextMonthDate, 'MMMM');

  return (
    <>
      <div className="flex justify-between items-center mb-6 gap-2 no-print">
        <div className="flex items-center gap-2">
          <h3 className="text-2xl font-bold font-headline text-primary flex items-center gap-2">
            <CreditCard className="h-5 w-5" />
            PA Payments CC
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
                Automatically lists every Monthly Budget item whose payment account is set to{' '}
                <strong>{CC_PAP_ACCOUNT_NAME}</strong>. Checking an item as paid logs an expense
                transaction from that card.
              </p>
            </PopoverContent>
          </Popover>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="secondary" className="text-xs">
            {CC_PAP_ACCOUNT_NAME}
          </Badge>
          <Button asChild variant="outline" size="sm" className="h-8 text-xs">
            <Link href="/monthly-budget">
              Open Monthly Budget
              <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </div>

      <Tabs defaultValue="current" className="w-full">
        <TabsList className="grid w-full grid-cols-2 bg-secondary/50 mb-6 no-print">
          <TabsTrigger value="current">{currentMonthLabel}</TabsTrigger>
          <TabsTrigger value="next">{nextMonthLabel}</TabsTrigger>
        </TabsList>
        <TabsContent value="current">
          <CcPapMonthTable month={month} onMutation={onMutation} />
        </TabsContent>
        <TabsContent value="next">
          <CcPapMonthTable month={nextMonthString} onMutation={onMutation} />
        </TabsContent>
      </Tabs>
    </>
  );
}
