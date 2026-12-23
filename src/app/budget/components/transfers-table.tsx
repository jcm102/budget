

'use client';

import React, { useState, useMemo } from 'react';
import { format, parse } from 'date-fns';
import { Pencil, Trash2, PlusCircle, Repeat, ArrowUpDown, ChevronDown, ChevronRight, Split, Send } from 'lucide-react';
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
import { BudgetForm } from '@/app/budget/components/budget-form';
import { useBudget } from '@/app/budget/hooks/use-budget';
import { useMonthlyBudget } from '@/app/monthly-budget/hooks/use-monthly-budget';
import { useAccountDetails } from '@/hooks/use-transferees';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';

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

export function TransfersTable({ month, onMutation }: { month: string, onMutation?: () => void }) {
  const { budgetItems, addBudgetItem, updateBudgetItem, deleteBudgetItem, toggleBudgetItemCompleted, toggleBudgetItemScheduled, isLoading } = useBudget(month, onMutation);
  const { categories: budgetCategories } = useMonthlyBudget(month);
  const { accounts } = useAccountDetails();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<BudgetItem | null>(null);
  const [sortConfig, setSortConfig] = useState<SortConfig>({ key: 'date', direction: 'ascending' });
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const transferItems = useMemo(() => budgetItems.filter(item => item.type === 'Transfers' && !item.isNextMonthView), [budgetItems]);

  const categoryPathMap = useMemo(() => {
    const byId = new Map<string, Category>();
    budgetCategories.forEach((c: Category) => byId.set(c.id, c));
    const map = new Map<string, string>();
    budgetCategories.forEach((c: Category) => {
      const parts: string[] = [c.name];
      let current = c;
      let guard = 0;
      while (current.parentId && current.parentId !== 'null' && current.parentId !== 'undefined' && guard < 10) {
        const parent = byId.get(current.parentId);
        if (!parent) break;
        parts.unshift(parent.name);
        current = parent;
        guard++;
      }
      map.set(c.id, parts.join(' › '));
    });
    return map;
  }, [budgetCategories]);

  const accountNameById = useMemo(() => {
    const map = new Map<string, string>();
    accounts.forEach(acc => map.set(acc.id, acc.name));
    return map;
  }, [accounts]);

  const toggleExpanded = (id: string) => {
    setExpandedIds(prev => ({ ...prev, [id]: !prev[id] }));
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

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
  };
  
  const requestSort = (key: keyof BudgetItem) => {
    let direction: 'ascending' | 'descending' = 'ascending';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
      direction = 'descending';
    }
    setSortConfig({ key, direction });
  };

  const sortedItems = useMemo(() => {
    let sortableItems = [...transferItems];
    if (sortConfig !== null) {
      sortableItems.sort((a, b) => {
        let aValue: any, bValue: any;
        if (sortConfig.key === 'date') {
            aValue = parseDate(a.date).getTime();
            bValue = parseDate(b.date).getTime();
        } else if (sortConfig.key === 'amount') {
            aValue = a.amount;
            bValue = b.amount;
        } else {
            aValue = a[sortConfig.key];
            bValue = b[sortConfig.key];
        }
        if (aValue < bValue) return sortConfig.direction === 'ascending' ? -1 : 1;
        if (aValue > bValue) return sortConfig.direction === 'ascending' ? 1 : -1;
        return 0;
      });
    }
    return sortableItems;
  }, [transferItems, sortConfig]);

  const renderLoadingSkeleton = () => {
    return Array.from({ length: 5 }).map((_, idx) => (
      <TableRow key={idx}>
        <TableCell><Skeleton className="h-4 w-4" /></TableCell>
        <TableCell><Skeleton className="h-4 w-4" /></TableCell>
        <TableCell><Skeleton className="h-4 w-[150px]" /></TableCell>
        <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
        <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
        <TableCell><Skeleton className="h-4 w-[80px]" /></TableCell>
        <TableCell><Skeleton className="h-4 w-[80px]" /></TableCell>
        <TableCell><Skeleton className="h-4 w-[60px]" /></TableCell>
        <TableCell className="text-right"><Skeleton className="h-8 w-16 ml-auto" /></TableCell>
      </TableRow>
    ));
  };

  const total = transferItems.reduce((acc, item) => acc + item.amount, 0);
  const remainingTotal = transferItems.filter(item => !item.completed).reduce((acc, item) => acc + item.amount, 0);

  return (
    <>
      <BudgetForm
        open={isFormOpen}
        onOpenChange={handleFormOpenChange}
        addBudgetItem={addBudgetItem}
        updateBudgetItem={updateBudgetItem}
        editingItem={editingItem}
        month={month}
        defaultType="Transfers"
      />
      <div className="flex justify-end items-center mb-6 gap-2 no-print">
        <Button onClick={() => setIsFormOpen(true)}>
          <PlusCircle className="mr-2 h-5 w-5" />
          Add Transfer
        </Button>
      </div>

       <div className="rounded-lg border bg-card text-card-foreground shadow-sm">
            <Table>
                <TableHeader>
                    <TableRow className="group">
                        <TableHead className="w-[50px]">Scheduled</TableHead>
                        <TableHead className="w-[50px]">Complete</TableHead>
                        <SortableHeader column="description" label="Description" sortConfig={sortConfig} requestSort={requestSort} />
                        <TableHead>From</TableHead>
                        <TableHead>To</TableHead>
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
                    sortedItems.map((item) => {
                    const splits = Array.isArray(item.splits) ? item.splits : [];
                    const hasSplits = splits.length > 0;
                    const isExpanded = !!expandedIds[item.id];

                    return (
                    <React.Fragment key={item.id}>
                    <TableRow data-state={item.completed ? "completed" : "" } className={cn(item.completed && "bg-accent/30 text-muted-foreground")}>
                        <TableCell>
                             <Checkbox
                             checked={item.scheduled}
                             onCheckedChange={() => toggleBudgetItemScheduled(item.id, item.scheduled || false)}
                             aria-label={`Mark ${item.description} as scheduled`}
                             />
                        </TableCell>
                        <TableCell>
                             <Checkbox
                             checked={item.completed}
                             onCheckedChange={() => toggleBudgetItemCompleted(item.id, item.completed || false)}
                             aria-label={`Mark ${item.description} as complete`}
                             />
                        </TableCell>
                        <TableCell className={cn("font-medium", item.completed && "line-through")}>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {hasSplits && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6 -ml-1.5 shrink-0"
                                  onClick={() => toggleExpanded(item.id)}
                                  aria-label={isExpanded ? 'Collapse transfer splits' : 'Expand transfer splits'}
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="h-4 w-4 text-primary" />
                                  ) : (
                                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                                  )}
                                </Button>
                              )}
                              <span>{item.description}</span>
                              {hasSplits && (
                                <Badge
                                  variant="secondary"
                                  className="text-[10px] px-1.5 py-0 h-4 gap-1 font-normal cursor-pointer no-print"
                                  onClick={() => toggleExpanded(item.id)}
                                >
                                  <Split className="h-2.5 w-2.5" />
                                  {splits.length} {splits.length === 1 ? 'split' : 'splits'}
                                </Badge>
                              )}
                            </div>
                        </TableCell>
                        <TableCell>{item.transferFrom}</TableCell>
                        <TableCell>
                          {item.transferTo && (item.transferTo.startsWith('E-Transfer:') || item.transferTo === 'E-Transfer (External)') ? (
                            <Badge variant="outline" className="gap-1 font-normal text-xs whitespace-nowrap">
                              <Send className="h-3 w-3 text-primary" />
                              {item.transferTo}
                            </Badge>
                          ) : (
                            item.transferTo
                          )}
                        </TableCell>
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
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleEdit(item)}>
                            <Pencil className="h-4 w-4" />
                            </Button>
                            <AlertDialog>
                            <AlertDialogTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-8 w-8 hover:text-destructive">
                                <Trash2 className="h-4 w-4" />
                                </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                                <AlertDialogDescription>
                                    This will permanently delete this budget item.
                                </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction onClick={() => deleteBudgetItem(item.id)} className={cn(buttonVariants({ variant: "destructive" }))}>
                                    Delete
                                </AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                            </AlertDialog>
                        </div>
                        </TableCell>
                    </TableRow>
                    {hasSplits && isExpanded && splits.map((sp, idx) => {
                      const catLabel = sp.categoryId ? (categoryPathMap.get(sp.categoryId) || 'Budget Category') : null;
                      const destLabel = sp.destinationAccountId ? (accountNameById.get(sp.destinationAccountId) || 'Account') : null;
                      const splitTitle =
                        sp.type === 'expense'
                          ? (sp.budgetItemName ? `${catLabel ? `${catLabel} › ` : ''}${sp.budgetItemName}` : (catLabel || 'Uncategorized Expense'))
                          : `Transfer to ${destLabel || 'Account'}`;
                      return (
                        <TableRow
                          key={`${item.id}-split-${sp.id || idx}`}
                          className="bg-muted/20 border-l-4 border-primary/30 hover:bg-muted/30"
                        >
                          <TableCell colSpan={2} />
                          <TableCell colSpan={5} className="py-2 text-xs text-muted-foreground">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 font-normal">
                                {sp.type === 'expense' ? 'Budget' : 'Transfer'}
                              </Badge>
                              <span className="font-medium text-foreground/85">{splitTitle}</span>
                            </div>
                          </TableCell>
                          <TableCell className="py-2 text-right text-xs font-medium text-muted-foreground">
                            {formatCurrency(Number(sp.amount) || 0)}
                          </TableCell>
                          <TableCell />
                        </TableRow>
                      );
                    })}
                    </React.Fragment>
                    );
                    })
                ) : (
                    <TableRow>
                    <TableCell colSpan={9} className="h-24 text-center">
                        No transfers added yet.
                    </TableCell>
                    </TableRow>
                )}
                </TableBody>
                {sortedItems.length > 0 && (
                    <TableFooter>
                            <TableRow>
                                <TableCell colSpan={7} className="font-semibold text-right">Remaining</TableCell>
                                <TableCell className="text-right font-semibold">{formatCurrency(remainingTotal)}</TableCell>
                                <TableCell />
                            </TableRow>
                            <TableRow>
                                <TableCell colSpan={7} className="font-semibold text-right">Total</TableCell>
                                <TableCell className="text-right font-semibold">{formatCurrency(total)}</TableCell>
                                <TableCell />
                            </TableRow>
                    </TableFooter>
                )}
            </Table>
        </div>
    </>
  );
}
