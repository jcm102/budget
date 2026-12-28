'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import { format, parse, addMonths } from 'date-fns';
import { Pencil, Trash2, PlusCircle, Repeat, Info, ArrowUpDown, RotateCcw, AlertCircle, ExternalLink } from 'lucide-react';
import type { BudgetItem, Category } from '@/types';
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { BudgetForm } from '@/app/budget/components/budget-form';
import { useBudget } from '@/app/budget/hooks/use-budget';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useMonthlyBudget } from '@/app/monthly-budget/hooks/use-monthly-budget';
import { isCcPapPaymentMethod } from '@/app/budget/components/pa-payments-cc-table';
import {
  computeMonthlyBudgetRowsByMatcher,
  isWsPapClearingPaymentMethod,
  WS_PAP_CLEARING_ACCOUNT_NAME,
  type MonthlyAccountBudgetRow,
} from '@/app/budget/components/spending-budget-table';

type SortConfig = {
    key: keyof BudgetItem;
    direction: 'ascending' | 'descending';
} | null;

const parseDate = (dateString: string) => {
    return parse(dateString.split('T')[0], 'yyyy-MM-dd', new Date());
};

const SortableHeader = ({ column, label, sortConfig, requestSort, className }: { column: keyof BudgetItem, label: string, sortConfig: SortConfig, requestSort: (key: keyof BudgetItem) => void, className?: string }) => {
  const isSorted = sortConfig?.key === column;
  const direction = isSorted ? sortConfig.direction : 'ascending';
  return (
    <TableHead className={className}>
      <Button variant="ghost" onClick={() => requestSort(column)}>
        {label}
        {isSorted && <ArrowUpDown className={`ml-2 h-4 w-4 transform ${direction === 'descending' ? 'rotate-180' : ''}`} />}
        {!isSorted && <ArrowUpDown className="ml-2 h-4 w-4 opacity-0 group-hover:opacity-50" />}
      </Button>
    </TableHead>
  )
}

type PaymentsTableContentProps = {
    items: BudgetItem[];
    isLoading: boolean;
    onEdit: (item: BudgetItem) => void;
    onDelete: (id: string, deleteType?: 'instance' | 'pattern') => void;
    onToggleCompleted: (id: string, completed: boolean) => void;
    categoryMap: Record<string, string>;
};

function PaymentsTableContent({ items, isLoading, onEdit, onDelete, onToggleCompleted, categoryMap }: PaymentsTableContentProps) {
    const [sortConfig, setSortConfig] = useState<SortConfig>(null);
    const [deletingItem, setDeletingItem] = useState<BudgetItem | null>(null);

    const sortedItems = useMemo(() => {
        let sortableItems = [...items];
        if (sortConfig !== null) {
            sortableItems.sort((a, b) => {
                let aVal = a[sortConfig.key];
                let bVal = b[sortConfig.key];

                if (sortConfig.key === 'date') {
                    aVal = parseDate(a.date as string).getTime();
                    bVal = parseDate(b.date as string).getTime();
                }

                if (aVal === undefined || aVal === null) return 1;
                if (bVal === undefined || bVal === null) return -1;

                if (aVal < bVal) {
                    return sortConfig.direction === 'ascending' ? -1 : 1;
                }
                if (aVal > bVal) {
                    return sortConfig.direction === 'ascending' ? 1 : -1;
                }
                return 0;
            });
        }
        return sortableItems;
    }, [items, sortConfig]);

    const requestSort = (key: keyof BudgetItem) => {
        let direction: 'ascending' | 'descending' = 'ascending';
        if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
            direction = 'descending';
        }
        setSortConfig({ key, direction });
    };

    const formatCurrency = (amount: number) => {
        return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
    };

    const renderLoadingSkeleton = () => (
        Array.from({ length: 3 }).map((_, i) => (
            <TableRow key={`skeleton-${i}`}>
                <TableCell colSpan={7}><Skeleton className="h-8 w-full" /></TableCell>
            </TableRow>
        ))
    );

    const total = items.reduce((acc, item) => acc + item.amount, 0);
    const remainingTotal = items.filter(item => !item.completed).reduce((acc, item) => acc + item.amount, 0);

    const handleDeleteInstance = () => {
        if (deletingItem) {
            onDelete(deletingItem.id, 'instance');
            setDeletingItem(null);
        }
    };

    const handleDeletePattern = () => {
        if (deletingItem) {
            onDelete(deletingItem.id, 'pattern');
            setDeletingItem(null);
        }
    };

    const handleDeleteOneTime = () => {
        if (deletingItem) {
            onDelete(deletingItem.id);
            setDeletingItem(null);
        }
    };

    return (
        <div className="rounded-lg border bg-card text-card-foreground shadow-sm">
            <div className="overflow-x-auto">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="w-[50px]">Paid</TableHead>
                            <SortableHeader column="description" label="Description" sortConfig={sortConfig} requestSort={requestSort} />
                            <TableHead>Category</TableHead>
                            <SortableHeader column="date" label="Date" sortConfig={sortConfig} requestSort={requestSort} />
                            <TableHead>Frequency</TableHead>
                            <SortableHeader column="amount" label="Amount" sortConfig={sortConfig} requestSort={requestSort} className="text-right" />
                            <TableHead className="w-[100px] text-right">Actions</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                    {isLoading ? (
                        renderLoadingSkeleton()
                    ) : sortedItems.length > 0 ? (
                        sortedItems.map((item) => (
                        <TableRow key={item.id} data-state={item.completed ? "completed" : "" } className={cn(item.completed && "bg-accent/30 text-muted-foreground")}>
                            <TableCell>
                                <Checkbox
                                checked={item.completed}
                                onCheckedChange={() => onToggleCompleted(item.id, item.completed || false)}
                                aria-label={`Mark ${item.description} as paid`}
                                />
                            </TableCell>
                            <TableCell className={cn("font-medium", item.completed && "line-through")}>{item.description}</TableCell>
                            <TableCell>{item.budgetCategoryId ? categoryMap[item.budgetCategoryId] || 'Uncategorized' : 'Uncategorized'}</TableCell>
                            <TableCell>{format(parseDate(item.date), 'PPP')}</TableCell>
                            <TableCell>
                            {item.frequency !== 'One-Time' ? (
                                <Badge variant="secondary" className="gap-1 items-center">
                                <Repeat className="h-3 w-3" /> {item.frequency}
                                </Badge>
                            ) : (
                                <Badge variant="outline">One-Time</Badge>
                            )}
                            </TableCell>
                            <TableCell className="text-right">{formatCurrency(item.amount)}</TableCell>
                            <TableCell className="text-right">
                            <div className="flex justify-end gap-2">
                                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onEdit(item)}>
                                <Pencil className="h-4 w-4" />
                                </Button>
                                <Button variant="ghost" size="icon" className="h-8 w-8 hover:text-destructive" onClick={() => setDeletingItem(item)}>
                                <Trash2 className="h-4 w-4" />
                                </Button>
                            </div>
                            </TableCell>
                        </TableRow>
                        ))
                    ) : (
                        <TableRow>
                        <TableCell colSpan={7} className="h-24 text-center">
                            No pre-authorized payments added yet.
                        </TableCell>
                        </TableRow>
                    )}
                    </TableBody>
                    {sortedItems.length > 0 && (
                        <TableFooter>
                                <TableRow>
                                    <TableCell colSpan={5} className="font-semibold text-right">Remaining</TableCell>
                                    <TableCell className="text-right font-semibold">{formatCurrency(remainingTotal)}</TableCell>
                                    <TableCell />
                                </TableRow>
                                <TableRow>
                                    <TableCell colSpan={5} className="font-semibold text-right">Total</TableCell>
                                    <TableCell className="text-right font-semibold">{formatCurrency(total)}</TableCell>
                                    <TableCell />
                                </TableRow>
                        </TableFooter>
                    )}
                </Table>
            </div>

            <Dialog open={!!deletingItem} onOpenChange={(open) => !open && setDeletingItem(null)}>
                <DialogContent className="sm:max-w-md">
                    {deletingItem && (
                        <>
                            <DialogHeader>
                                <DialogTitle>
                                    {deletingItem.id.includes('-') ? "Delete Recurring Item" : "Delete Pre-Authorized Payment"}
                                </DialogTitle>
                                <DialogDescription>
                                    {deletingItem.id.includes('-') 
                                        ? "This is a recurring pre-authorized payment. Would you like to delete only this specific instance, or the entire recurring series?"
                                        : "Are you sure you want to delete this pre-authorized payment? This action cannot be undone."
                                    }
                                </DialogDescription>
                            </DialogHeader>
                            <DialogFooter className="flex flex-col sm:flex-row gap-2 sm:justify-end mt-4">
                                <Button variant="outline" onClick={() => setDeletingItem(null)}>
                                    Cancel
                                </Button>
                                {deletingItem.id.includes('-') ? (
                                    <>
                                        <Button variant="outline" onClick={handleDeleteInstance}>
                                            This Instance Only
                                        </Button>
                                        <Button variant="destructive" onClick={handleDeletePattern}>
                                            Entire Series
                                        </Button>
                                    </>
                                ) : (
                                    <Button variant="destructive" onClick={handleDeleteOneTime}>
                                        Delete
                                    </Button>
                                )}
                            </DialogFooter>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    )
}

export function PaPaymentsTable({ month, onMutation }: { month: string, onMutation?: () => void }) {
  const { budgetItems, addBudgetItem, updateBudgetItem, deleteBudgetItem, toggleBudgetItemCompleted, cycleBudgetItems, isLoading } = useBudget(month, onMutation);
  const { categories: budgetCategories, budgetItems: monthlyBudgetItems } = useMonthlyBudget(month);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<BudgetItem | null>(null);
  const [addingMissingId, setAddingMissingId] = useState<string | null>(null);

  const currentMonthLabel = format(parse(month + '-01', 'yyyy-MM-dd', new Date()), 'MMMM');
  const nextMonthLabel = format(addMonths(parse(month + '-01', 'yyyy-MM-dd', new Date()), 1), 'MMMM');

  const { currentMonthItems, nextMonthItems } = useMemo(() => {
    const catById = new Map(budgetCategories.map(c => [c.id, c]));
    const isLinkedToCcPap = (item: BudgetItem) => {
      if (!item.budgetCategoryId) return false;
      let current = catById.get(item.budgetCategoryId);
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

    const allPaPayments = budgetItems.filter(
      item => item.type === 'Pre-Authorized Payments' && !isLinkedToCcPap(item)
    );
    return {
      currentMonthItems: allPaPayments.filter(item => !item.isNextMonthView),
      nextMonthItems: allPaPayments.filter(item => item.isNextMonthView),
    };
  }, [budgetItems, budgetCategories]);

  const categoryMap = useMemo(() => {
    return budgetCategories.reduce((map, category) => {
        map[category.id] = category.name;
        return map;
    }, {} as Record<string, string>);
  }, [budgetCategories]);

  // Surface any Monthly Budget items tagged Wealthsimple PAP/Clearing Acct. that aren't already in PA Payments (Chequing)
  const unmatchedMonthlyPapItems = useMemo(() => {
    const papRows = computeMonthlyBudgetRowsByMatcher(
      budgetCategories,
      monthlyBudgetItems,
      [],
      (pm, { sub }) => !sub?.isWorksheet && isWsPapClearingPaymentMethod(pm)
    );

    const coveredCategoryIds = new Set(
      currentMonthItems.map(i => i.budgetCategoryId).filter((id): id is string => Boolean(id))
    );
    const coveredNames = new Set(
      currentMonthItems.map(i => (i.description || '').trim().toLowerCase())
    );

    // Also ignore items already covered via a Transfer split on Budget Overview
    const coveredByTransferSplit = new Set<string>();
    budgetItems
      .filter(i => i.type === 'Transfers' && !i.isNextMonthView && Array.isArray(i.splits))
      .forEach(i => {
        i.splits!.forEach(s => {
          if (s.categoryId) coveredByTransferSplit.add(s.categoryId);
          if (s.budgetItemName) coveredByTransferSplit.add(s.budgetItemName.trim().toLowerCase());
        });
      });

    return papRows.filter(row => {
      const nameLower = row.name.trim().toLowerCase();
      const catLower = row.categoryName.trim().toLowerCase();
      if (coveredNames.has(nameLower) || coveredNames.has(catLower)) return false;
      if (coveredCategoryIds.has(row.categoryId)) return false;
      if (coveredByTransferSplit.has(row.categoryId) || coveredByTransferSplit.has(nameLower)) return false;
      return row.budgeted > 0;
    });
  }, [budgetCategories, monthlyBudgetItems, currentMonthItems, budgetItems]);

  const handleQuickAddMissingPa = async (row: MonthlyAccountBudgetRow) => {
    try {
      setAddingMissingId(row.id);
      const targetDate = row.paymentDate ? row.paymentDate.split('T')[0] : `${month}-01`;
      await addBudgetItem({
        type: 'Pre-Authorized Payments',
        category: 'N/A',
        description: row.name,
        amount: Math.round(row.budgeted * 100) / 100,
        date: targetDate,
        frequency: row.recurring ? 'Monthly' : 'One-Time',
        budgetCategoryId: row.categoryId,
        completed: false,
      });
    } finally {
      setAddingMissingId(null);
    }
  };

  const handleEdit = (item: BudgetItem) => {
    setEditingItem(item);
    setIsFormOpen(true);
  };

  const handleFormOpenChange = (isOpen: boolean) => {
    setIsFormOpen(isOpen);
    if (!isOpen) {
      setEditingItem(null);
    }
  };

  return (
    <>
      <BudgetForm
        open={isFormOpen}
        onOpenChange={handleFormOpenChange}
        addBudgetItem={addBudgetItem}
        updateBudgetItem={updateBudgetItem}
        editingItem={editingItem}
        month={month}
      />
      <div className="flex justify-between items-center mb-6 gap-2 no-print">
        <div className="flex items-center gap-2">
            <h3 className="text-2xl font-bold font-headline text-primary">PA Payments (Chequing)</h3>
            <Popover>
            <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-foreground">
                <Info className="h-4 w-4" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80">
                <p className="text-sm">
                    Items that will come out of the chequing account this month.
                </p>
            </PopoverContent>
            </Popover>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
            <Button asChild variant="outline" size="sm" className="h-9 text-xs">
              <Link href="/monthly-budget">
                Monthly Budget
                <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
              </Link>
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" disabled={budgetItems.filter(item => item.type === 'Pre-Authorized Payments').length === 0}>
                  <RotateCcw className="mr-2 h-4 w-4" />
                  Monthly Reset
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will uncheck all paid items and advance their dates to the next month based on their frequency. This cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={() => cycleBudgetItems('Pre-Authorized Payments')} className={cn(buttonVariants({ variant: "default" }))}>
                    Yes, Reset Payments
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            <Button onClick={() => setIsFormOpen(true)}>
            <PlusCircle className="mr-2 h-5 w-5" />
            Add Budget Item
            </Button>
        </div>
      </div>
      {unmatchedMonthlyPapItems.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-300/70 bg-amber-50/70 dark:border-amber-800/60 dark:bg-amber-950/30 p-3.5 text-xs no-print">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-2">
              <div className="font-semibold text-amber-900 dark:text-amber-200">
                {unmatchedMonthlyPapItems.length} Monthly Budget{' '}
                {unmatchedMonthlyPapItems.length === 1 ? 'item' : 'items'} assigned to{' '}
                {WS_PAP_CLEARING_ACCOUNT_NAME} not listed below (
                {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
                  unmatchedMonthlyPapItems.reduce((s, r) => s + r.budgeted, 0)
                )}
                )
              </div>
              <div className="flex flex-wrap gap-2">
                {unmatchedMonthlyPapItems.map(row => (
                  <div
                    key={row.id}
                    className="inline-flex items-center gap-2 rounded-md border bg-background px-2.5 py-1 shadow-xs"
                  >
                    <span className="font-medium text-foreground">{row.name}</span>
                    <span className="text-muted-foreground">
                      ({row.categoryName}) •{' '}
                      {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(row.budgeted)}
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-6 px-2 text-[11px]"
                      disabled={addingMissingId === row.id}
                      onClick={() => handleQuickAddMissingPa(row)}
                    >
                      <PlusCircle className="mr-1 h-3 w-3" />
                      {addingMissingId === row.id ? 'Adding...' : 'Add to PA'}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <Tabs defaultValue="current" className="w-full">
        <TabsList className="grid w-full grid-cols-2 bg-secondary/50 mb-6 no-print">
            <TabsTrigger value="current">{currentMonthLabel}</TabsTrigger>
            <TabsTrigger value="next">{nextMonthLabel}</TabsTrigger>
        </TabsList>
        <TabsContent value="current">
            <PaymentsTableContent
                items={currentMonthItems}
                isLoading={isLoading}
                onEdit={handleEdit}
                onDelete={deleteBudgetItem}
                onToggleCompleted={toggleBudgetItemCompleted}
                categoryMap={categoryMap}
            />
        </TabsContent>
        <TabsContent value="next">
             <PaymentsTableContent
                items={nextMonthItems}
                isLoading={isLoading}
                onEdit={handleEdit}
                onDelete={deleteBudgetItem}
                onToggleCompleted={toggleBudgetItemCompleted}
                categoryMap={categoryMap}
            />
        </TabsContent>
      </Tabs>
    </>
  );
}
