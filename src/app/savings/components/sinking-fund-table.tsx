'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { format, addMonths, subMonths } from 'date-fns';
import {
  Pencil,
  Trash2,
  PlusCircle,
  DollarSign,
  MinusCircle,
  Info,
  ChevronDown,
  ChevronRight as ChevronRightSmall,
  MoreHorizontal,
  RotateCcw,
  ArrowRightLeft,
  ChevronLeft,
  ChevronRight,
  Power,
  Search,
  X,
  PiggyBank,
  Target,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  Repeat,
  RefreshCw,
  CalendarDays,
  ChevronsDownUp,
  ChevronsUpDown,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import type { SavingsItem, Category, SubscriptionItem, SinkingFundMilestone } from '@/types';
import * as z from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';

import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { SinkingFundForm } from './sinking-fund-form';
import { UpcomingDueStrip } from './upcoming-due-strip';
import { useSavings, getExchangeRateForItem, calculateMonthlyAmount, getActiveCycle, getSavingWindowInfo } from '../hooks/use-savings';
import {
  advanceDateByRecurrence,
  detectSubscriptionFundDrift,
  getFundingHealth,
  parseLocalDate,
} from '../lib/sinking-fund-utils';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { Progress } from '@/components/ui/progress';
import { useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { useExchangeRate } from '@/hooks/use-exchange-rate';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useSinkingFundCategories } from '@/hooks/use-sinking-fund-categories';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SinkingFundTransferForm } from './sinking-fund-transfer-form';
import * as SubscriptionService from '@/services/subscription-service';

const transactionSchema = z.object({
  amount: z.coerce.number().min(0.01, 'Amount must be greater than zero.'),
});

const formatCurrency = (amount: number, currency: 'CAD' | 'USD' = 'CAD') => {
  const formatted = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
  }).format(amount);
  return currency === 'USD' ? `${formatted} USD` : formatted;
};

function TransactionDialog({
  item,
  transactionType,
  onSave,
  children,
  defaultAmount,
  displayCurrency = 'CAD',
}: {
  item: SavingsItem;
  transactionType: 'deposit' | 'withdraw';
  onSave: (amount: number) => void;
  children: React.ReactNode;
  defaultAmount: number;
  displayCurrency?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const form = useForm<z.infer<typeof transactionSchema>>({
    resolver: zodResolver(transactionSchema),
    defaultValues: { amount: defaultAmount },
  });

  useEffect(() => {
    if (isOpen) {
      form.reset({ amount: defaultAmount });
      setIsEditing(false);
    }
  }, [isOpen, defaultAmount, form]);

  const onSubmit = (values: z.infer<typeof transactionSchema>) => {
    onSave(values.amount);
    setIsOpen(false);
    form.reset();
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {transactionType === 'deposit' ? 'Deposit to' : 'Withdraw from'} &ldquo;{item.name}&rdquo;
          </DialogTitle>
          <DialogDescription>
            Enter the amount you wish to {transactionType} (in {displayCurrency}).
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            {isEditing ? (
              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Amount ({displayCurrency})</FormLabel>
                    <FormControl>
                      <Input type="number" step="0.01" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : (
              <div className="flex items-center space-x-2">
                <span className="text-sm font-medium">
                  {formatCurrency(form.getValues('amount'), displayCurrency as 'CAD' | 'USD')}
                </span>
                <Button type="button" variant="ghost" size="sm" onClick={() => setIsEditing(true)}>
                  Edit
                </Button>
              </div>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setIsEditing(false);
                  setIsOpen(false);
                  form.reset({ amount: defaultAmount });
                }}
              >
                Cancel
              </Button>
              <Button type="submit">Confirm {transactionType}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

type SortConfig = {
  key: keyof SavingsItem | 'monthlyAmount' | 'progress';
  direction: 'ascending' | 'descending';
} | null;

const SortableHeader = ({
  column,
  label,
  sortConfig,
  requestSort,
  className,
}: {
  column: NonNullable<SortConfig>['key'];
  label: string;
  sortConfig: SortConfig;
  requestSort: (key: NonNullable<SortConfig>['key']) => void;
  className?: string;
}) => {
  const isSorted = sortConfig !== null && sortConfig.key === column;
  const direction = isSorted && sortConfig ? sortConfig.direction : 'ascending';
  return (
    <TableHead className={className}>
      <Button
        variant="ghost"
        size="sm"
        className={cn('-ml-3 h-8', className?.includes('text-right') && 'ml-0 -mr-3')}
        onClick={() => requestSort(column)}
      >
        {label}
        {isSorted && (
          <ChevronDown
            className={`ml-1.5 h-3.5 w-3.5 transform ${direction === 'descending' ? 'rotate-180' : ''}`}
          />
        )}
        {!isSorted && <ChevronDown className="ml-1.5 h-3.5 w-3.5 opacity-0 group-hover:opacity-50" />}
      </Button>
    </TableHead>
  );
};

function FundsTable({
  items,
  sortConfig,
  requestSort,
  handleEdit,
  handleTransaction,
  handleReset,
  deleteSavingsItem,
  updateSavingsItem,
  exchangeRate,
  onOpenTransfer,
  subscriptionsByFundId,
  syncingFundId,
  onSyncFromSubscription,
  onToggleMilestoneCompleted,
}: {
  items: SavingsItem[];
  sortConfig: SortConfig;
  requestSort: (key: any) => void;
  handleEdit: (item: SavingsItem) => void;
  handleTransaction: (item: SavingsItem, amount: number, type: 'deposit' | 'withdraw') => void;
  handleReset: (item: SavingsItem) => void;
  deleteSavingsItem: (id: string) => void;
  updateSavingsItem: (id: string, data: Partial<Omit<SavingsItem, 'id' | 'monthlyAmount'>>) => void;
  exchangeRate: number | null;
  onOpenTransfer: (sourceFund: SavingsItem) => void;
  subscriptionsByFundId: Record<string, SubscriptionItem[]>;
  syncingFundId: string | null;
  onSyncFromSubscription: (subId: string, fundId: string) => void;
  onToggleMilestoneCompleted: (item: SavingsItem, milestoneId: string) => void;
}) {
  const hasUsdItems = useMemo(() => items.some(i => i.currency === 'USD'), [items]);
  const [expandedMilestones, setExpandedMilestones] = useState<Record<string, boolean>>({});

  const toggleMilestoneExpand = (fundId: string) => {
    setExpandedMilestones(prev => ({ ...prev, [fundId]: !prev[fundId] }));
  };

  const sortedItems = useMemo(() => {
    const sortableItems = [...items];
    if (sortConfig !== null) {
      sortableItems.sort((a, b) => {
        let aValue: any, bValue: any;

        if (sortConfig.key === 'progress') {
          aValue = a.totalCost ? (a.amount / a.totalCost) * 100 : 0;
          bValue = b.totalCost ? (b.amount / b.totalCost) * 100 : 0;
        } else if (sortConfig.key === 'monthlyAmount') {
          aValue = a.monthlyAmount || 0;
          bValue = b.monthlyAmount || 0;
        } else if (sortConfig.key === 'dueDate') {
          aValue = a.dueDate ? parseLocalDate(a.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
          bValue = b.dueDate ? parseLocalDate(b.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
        } else {
          aValue = a[sortConfig.key as keyof SavingsItem] ?? '';
          bValue = b[sortConfig.key as keyof SavingsItem] ?? '';
        }

        if (aValue < bValue) return sortConfig.direction === 'ascending' ? -1 : 1;
        if (aValue > bValue) return sortConfig.direction === 'ascending' ? 1 : -1;
        return 0;
      });
    }
    return sortableItems;
  }, [items, sortConfig]);

  const totals = useMemo(() => {
    return items.reduce(
      (acc, item) => {
        const rate = getExchangeRateForItem(item, exchangeRate);
        const isUsd = item.currency === 'USD';
        acc.balance += isUsd ? item.amount * rate : item.amount;
        acc.goal += isUsd ? (item.totalCost || 0) * rate : (item.totalCost || 0);
        acc.monthly += isUsd ? (item.monthlyAmount || 0) * rate : (item.monthlyAmount || 0);
        return acc;
      },
      { balance: 0, goal: 0, monthly: 0 }
    );
  }, [items, exchangeRate]);

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="group">
            <SortableHeader column="name" label="Fund Name" sortConfig={sortConfig} requestSort={requestSort} />
            <SortableHeader column="amount" label="Balance" sortConfig={sortConfig} requestSort={requestSort} className="text-right" />
            <SortableHeader column="totalCost" label="Goal" sortConfig={sortConfig} requestSort={requestSort} className="text-right" />
            <SortableHeader column="progress" label="Progress & Health" sortConfig={sortConfig} requestSort={requestSort} className="min-w-[170px]" />
            <SortableHeader column="monthlyAmount" label="Monthly" sortConfig={sortConfig} requestSort={requestSort} className="text-right" />
            <SortableHeader column="dueDate" label="Due Date" sortConfig={sortConfig} requestSort={requestSort} />
            {hasUsdItems && (
              <TableHead className="text-right">
                <div className="flex items-center justify-end gap-1">
                  CAD
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-5 w-5 text-muted-foreground">
                        <Info className="h-3 w-3" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="text-sm w-60">
                      Estimated CAD monthly contribution for USD funds based on your configured exchange rate ({exchangeRate}).
                    </PopoverContent>
                  </Popover>
                </div>
              </TableHead>
            )}
            <TableHead className="w-[175px] text-right no-print">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sortedItems.map(item => {
            const progress =
              item.totalCost && item.totalCost > 0
                ? Math.min(100, (item.amount / item.totalCost) * 100)
                : 0;
            const rate = getExchangeRateForItem(item, exchangeRate);
            const cadContribution =
              item.currency === 'USD' && item.monthlyAmount ? item.monthlyAmount * rate : null;
            const health = getFundingHealth(item);
            const linkedSubs = subscriptionsByFundId[item.id] || [];
            const singleSub = linkedSubs.length === 1 ? linkedSubs[0] : undefined;
            const drift = singleSub
              ? detectSubscriptionFundDrift(singleSub, item, linkedSubs.length)
              : { isDrifted: false, reasons: [] };
            const milestones = Array.isArray(item.milestones) && item.milestones.length > 0
              ? [...item.milestones].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
              : [];
            const hasMilestones = milestones.length > 0;
            const isMilestonesOpen = Boolean(expandedMilestones[item.id]);
            const uncompletedCount = milestones.filter(m => !m.completed).length;

            return (
              <React.Fragment key={item.id}>
              <TableRow className={cn(item.status === 'inactive' && 'opacity-60 bg-muted/20')}>
                <TableCell className="font-medium">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {hasMilestones && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 -ml-1.5 shrink-0"
                        title={isMilestonesOpen ? 'Hide target dates' : 'Show target dates'}
                        onClick={() => toggleMilestoneExpand(item.id)}
                      >
                        {isMilestonesOpen ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRightSmall className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    )}
                    <Link href={`/sinking-funds/${item.id}`} className="hover:underline">
                      {item.name}
                    </Link>
                    {hasMilestones && (
                      <button
                        type="button"
                        onClick={() => toggleMilestoneExpand(item.id)}
                        className="inline-flex items-center"
                      >
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 gap-1 hover:bg-accent">
                          <CalendarDays className="h-2.5 w-2.5" />
                          {uncompletedCount}/{milestones.length} dates
                        </Badge>
                      </button>
                    )}
                    {item.currency === 'USD' && (
                      <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                        USD
                      </Badge>
                    )}
                    {item.status === 'inactive' && (
                      <Badge variant="outline" className="bg-muted text-muted-foreground text-[10px] px-1.5 py-0">
                        Inactive
                      </Badge>
                    )}
                    {linkedSubs.length > 0 && (
                      <Link href="/subscriptions" title={linkedSubs.map(s => s.serviceName).join(', ')}>
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 gap-1 hover:bg-secondary/80">
                          <Repeat className="h-2.5 w-2.5" />
                          {linkedSubs.length === 1 ? 'Subscription' : `${linkedSubs.length} Subs`}
                        </Badge>
                      </Link>
                    )}
                  </div>
                  {drift.isDrifted && singleSub && (
                    <button
                      type="button"
                      disabled={syncingFundId === item.id}
                      onClick={() => onSyncFromSubscription(singleSub.id, item.id)}
                      title={drift.reasons.join(' · ')}
                      className="mt-1 inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400 font-medium hover:underline no-print"
                    >
                      <AlertTriangle className="h-3 w-3" />
                      {syncingFundId === item.id ? 'Syncing...' : 'Out of sync with subscription · Sync'}
                    </button>
                  )}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {formatCurrency(item.amount, item.currency)}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {item.totalCost ? formatCurrency(item.totalCost, item.currency) : '-'}
                </TableCell>
                <TableCell>
                  {item.totalCost ? (
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Progress value={progress} className="w-[95px] h-2" />
                        <span className="text-xs text-muted-foreground">{Math.round(progress)}%</span>
                      </div>
                      {health.status === 'funded' && (
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" /> Funded
                        </Badge>
                      )}
                      {health.status === 'on-track' && item.dueDate && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 text-emerald-700 dark:text-emerald-400 border-emerald-500/40">
                          On Track
                        </Badge>
                      )}
                      {(health.status === 'behind' || health.status === 'overdue') && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-500/70 text-amber-700 dark:text-amber-400">
                          {health.status === 'overdue' ? 'Overdue' : 'Behind'}{' '}
                          {formatCurrency(health.shortfall, item.currency)}
                        </Badge>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">Ongoing</span>
                  )}
                </TableCell>
                <TableCell className="text-right font-semibold text-primary whitespace-nowrap">
                  {(item as any).isFundedForMonth ? (
                    <div>
                      <div className="text-emerald-600 dark:text-emerald-400">{formatCurrency(0, item.currency)}</div>
                      <div className="text-[11px] font-medium text-emerald-600/90 dark:text-emerald-400/90">
                        {(item as any).savingWindowLabel}
                      </div>
                    </div>
                  ) : (
                    <>
                      <div>{item.monthlyAmount ? formatCurrency(item.monthlyAmount, item.currency) : '-'}</div>
                      {(item as any).savingWindowLabel && (
                        <div className="text-[11px] font-normal text-muted-foreground">
                          {(item as any).savingWindowLabel}
                        </div>
                      )}
                    </>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {item.dueDate ? format(parseLocalDate(item.dueDate), 'MMM d, yyyy') : '-'}
                </TableCell>
                {hasUsdItems && (
                  <TableCell className="text-right text-muted-foreground whitespace-nowrap">
                    {cadContribution ? formatCurrency(cadContribution, 'CAD') : '-'}
                  </TableCell>
                )}
                <TableCell className="text-right no-print">
                  <div className="flex items-center justify-end gap-1">
                    <TransactionDialog
                      item={item}
                      transactionType="deposit"
                      defaultAmount={cadContribution ?? item.monthlyAmount ?? 0}
                      displayCurrency="CAD"
                      onSave={(amount) => handleTransaction(item, amount, 'deposit')}
                    >
                      <Button variant="outline" size="sm" className="h-7 px-2 text-xs">
                        <DollarSign className="h-3.5 w-3.5 mr-0.5" />
                        Fund
                      </Button>
                    </TransactionDialog>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      title="Edit Sinking Fund"
                      onClick={() => handleEdit(item)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-7 w-7">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <TransactionDialog
                          item={item}
                          transactionType="withdraw"
                          defaultAmount={cadContribution ?? item.monthlyAmount ?? 0}
                          displayCurrency="CAD"
                          onSave={(amount) => handleTransaction(item, amount, 'withdraw')}
                        >
                          <button className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground w-full">
                            <MinusCircle className="mr-2 h-4 w-4" /> Withdraw
                          </button>
                        </TransactionDialog>
                        <DropdownMenuItem onClick={() => onOpenTransfer(item)}>
                          <ArrowRightLeft className="mr-2 h-4 w-4" /> Transfer
                        </DropdownMenuItem>
                        {drift.isDrifted && singleSub && (
                          <DropdownMenuItem
                            onClick={() => onSyncFromSubscription(singleSub.id, item.id)}
                          >
                            <RefreshCw className="mr-2 h-4 w-4" /> Sync from Subscription
                          </DropdownMenuItem>
                        )}
                        {!item.dueDate && (
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <button className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground w-full">
                                <RotateCcw className="mr-2 h-4 w-4" /> Reset
                              </button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                                <AlertDialogDescription>
                                  This will reset the saved balance for &quot;{item.name}&quot; to zero. This is useful for ongoing funds you&apos;ve just spent.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction onClick={() => handleReset(item)}>
                                  Reset Balance
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => {
                            const isActivating = item.status === 'inactive';
                            const todayStr = format(new Date(), 'yyyy-MM-dd');
                            updateSavingsItem(item.id, {
                              status: isActivating ? 'active' : 'inactive',
                              activatedAt: isActivating ? todayStr : null,
                            });
                          }}
                        >
                          <Power className="mr-2 h-4 w-4" />{' '}
                          {item.status === 'inactive' ? 'Mark Active' : 'Mark Inactive'}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleEdit(item)}>
                          <Pencil className="mr-2 h-4 w-4" /> Edit
                        </DropdownMenuItem>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <button className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground w-full text-destructive">
                              <Trash2 className="mr-2 h-4 w-4" /> Delete
                            </button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                              <AlertDialogDescription>
                                This will permanently delete this sinking fund and all its transaction history.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => deleteSavingsItem(item.id)}
                                className={cn(buttonVariants({ variant: 'destructive' }))}
                              >
                                Delete
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </TableCell>
              </TableRow>
              {hasMilestones && isMilestonesOpen && milestones.map((ms: SinkingFundMilestone) => {
                const isNextActive = !ms.completed && ms.dueDate === item.dueDate;
                return (
                  <TableRow
                    key={`${item.id}-ms-${ms.id}`}
                    className={cn('bg-muted/25 hover:bg-muted/40 text-xs', ms.completed && 'opacity-60')}
                  >
                    <TableCell className="pl-10">
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={Boolean(ms.completed)}
                          onCheckedChange={() => onToggleMilestoneCompleted(item, ms.id)}
                          aria-label={`Mark ${ms.label || ms.dueDate} completed`}
                        />
                        <span className={cn('font-medium', ms.completed && 'line-through')}>
                          {ms.label || format(parseLocalDate(ms.dueDate), 'MMM d, yyyy')}
                        </span>
                        {isNextActive && (
                          <Badge variant="default" className="text-[10px] px-1.5 py-0">
                            Active Target
                          </Badge>
                        )}
                        {ms.completed && (
                          <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                            Done
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell />
                    <TableCell className="text-right font-medium whitespace-nowrap">
                      {formatCurrency(ms.amount, item.currency)}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {ms.completed ? 'Completed' : isNextActive ? 'Saving now' : 'Upcoming'}
                    </TableCell>
                    <TableCell />
                    <TableCell className="whitespace-nowrap">
                      {ms.dueDate ? format(parseLocalDate(ms.dueDate), 'MMM d, yyyy') : '-'}
                    </TableCell>
                    {hasUsdItems && <TableCell />}
                    <TableCell className="no-print" />
                  </TableRow>
                );
              })}
              </React.Fragment>
            );
          })}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell className="font-semibold">Totals (CAD)</TableCell>
            <TableCell className="text-right font-semibold">{formatCurrency(totals.balance, 'CAD')}</TableCell>
            <TableCell className="text-right font-semibold">{formatCurrency(totals.goal, 'CAD')}</TableCell>
            <TableCell />
            <TableCell className="text-right font-semibold text-primary">
              {formatCurrency(totals.monthly, 'CAD')}
            </TableCell>
            <TableCell colSpan={hasUsdItems ? 3 : 2} />
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}

export function SinkingFundTable() {
  const {
    savingsItems,
    addSavingsItem,
    updateSavingsItem,
    deleteSavingsItem,
    fundSinkingFund,
    withdrawFromSinkingFund,
    resetSinkingFund,
    transferSinkingFund,
    fetchSavingsItems,
    isLoading,
  } = useSavings();
  const { categories, isLoading: isLoadingCategories } = useSinkingFundCategories();
  const { user } = useUser();
  const { toast } = useToast();
  const { exchangeRate } = useExchangeRate();

  const [subscriptions, setSubscriptions] = useState<SubscriptionItem[]>([]);
  const [syncingFundId, setSyncingFundId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [openCategories, setOpenCategories] = useState<string[]>([]);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<SavingsItem | null>(null);
  const [fundedItemPrompt, setFundedItemPrompt] = useState<SavingsItem | null>(null);
  const [prefillItem, setPrefillItem] = useState<Partial<SavingsItem> | undefined>(undefined);
  const [sortConfig, setSortConfig] = useState<SortConfig>({ key: 'name', direction: 'ascending' });

  const [isTransferFormOpen, setIsTransferFormOpen] = useState(false);
  const [sourceFund, setSourceFund] = useState<SavingsItem | null>(null);

  const loadSubscriptions = useCallback(async () => {
    try {
      const subs = await SubscriptionService.getSubscriptions('all');
      setSubscriptions(subs);
    } catch (error) {
      console.error('Failed to load subscriptions for sinking funds:', error);
    }
  }, []);

  useEffect(() => {
    loadSubscriptions();
  }, [loadSubscriptions]);

  const subscriptionsByFundId = useMemo(() => {
    const map: Record<string, SubscriptionItem[]> = {};
    for (const sub of subscriptions) {
      if (sub.sinkingFundId) {
        if (!map[sub.sinkingFundId]) map[sub.sinkingFundId] = [];
        map[sub.sinkingFundId].push(sub);
      }
    }
    return map;
  }, [subscriptions]);

  const handleSyncFromSubscription = async (subId: string, fundId: string) => {
    try {
      setSyncingFundId(fundId);
      const res = await SubscriptionService.syncLinkedSinkingFund(subId);
      if (res.synced) {
        await fetchSavingsItems();
        toast({
          title: 'Sinking Fund synced',
          description: `Updated "${res.fundName}" from its linked subscription.`,
        });
      }
    } catch (error) {
      console.error('Failed to sync from subscription:', error);
      toast({
        title: 'Error',
        description: 'Could not sync Sinking Fund from subscription.',
        variant: 'destructive',
      });
    } finally {
      setSyncingFundId(null);
    }
  };

  const handleToggleMilestoneCompleted = async (item: SavingsItem, milestoneId: string) => {
    const rawItem = savingsItems.find(s => s.id === item.id);
    if (!rawItem?.milestones) return;
    const updatedMilestones = rawItem.milestones.map(m =>
      m.id === milestoneId ? { ...m, completed: !m.completed } : m
    );
    const sorted = [...updatedMilestones].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const nextUncompleted = sorted.find(m => !m.completed) || sorted[0];

    await updateSavingsItem(rawItem.id, {
      milestones: sorted,
      dueDate: nextUncompleted?.dueDate || null,
      totalCost: nextUncompleted?.amount || null,
    });
  };

  // Month navigation — defaults to the current month
  const [selectedMonth, setSelectedMonth] = useState(() => format(new Date(), 'yyyy-MM'));
  const currentMonth = format(new Date(), 'yyyy-MM');
  const selectedMonthDate = useMemo(() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    return new Date(y, m - 1, 1);
  }, [selectedMonth]);

  const goToPrevMonth = () => {
    const prevMonth = format(subMonths(selectedMonthDate, 1), 'yyyy-MM');
    if (prevMonth < currentMonth) {
      setSelectedMonth(currentMonth);
    } else {
      setSelectedMonth(prevMonth);
    }
  };
  const goToNextMonth = () => setSelectedMonth(format(addMonths(selectedMonthDate, 1), 'yyyy-MM'));

  const adjustedItems = useMemo(
    () =>
      savingsItems.map(item => {
        const activeCycle = getActiveCycle(item, selectedMonthDate);
        const savingWindow = getSavingWindowInfo(item, selectedMonthDate);
        return {
          ...item,
          dueDate: activeCycle.dueDate,
          totalCost: activeCycle.totalCost,
          goal: activeCycle.goal,
          monthlyAmount: calculateMonthlyAmount(item, selectedMonthDate),
          savingWindowLabel: savingWindow?.label ?? null,
          isFundedForMonth: Boolean(savingWindow?.isFundedForMonth),
        };
      }),
    [savingsItems, selectedMonthDate]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return adjustedItems.filter(item => {
      const health = getFundingHealth(item);
      const linkedSubs = subscriptionsByFundId[item.id] || [];

      if (statusFilter === 'active' && item.status === 'inactive') return false;
      if (statusFilter === 'inactive' && item.status !== 'inactive') return false;
      if (statusFilter === 'funded' && health.status !== 'funded') return false;
      if (statusFilter === 'behind' && health.status !== 'behind' && health.status !== 'overdue') {
        return false;
      }
      if (statusFilter === 'subscriptions' && linkedSubs.length === 0) return false;

      if (q) {
        const catName = (categories.find(c => c.id === item.categoryId)?.name || '').toLowerCase();
        const subNames = linkedSubs.map(s => s.serviceName.toLowerCase()).join(' ');
        if (
          !item.name.toLowerCase().includes(q) &&
          !catName.includes(q) &&
          !subNames.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [adjustedItems, searchQuery, statusFilter, categories, subscriptionsByFundId]);

  const handleOpenTransferForm = (fund: SavingsItem) => {
    setSourceFund(fund);
    setIsTransferFormOpen(true);
  };

  const handleEdit = (item: SavingsItem) => {
    setEditingItem(item);
    setIsFormOpen(true);
  };

  const handleFormOpenChange = (isOpen: boolean) => {
    setIsFormOpen(isOpen);
    if (!isOpen) {
      setEditingItem(null);
      setPrefillItem(undefined);
    }
  };

  const requestSort = (key: NonNullable<SortConfig>['key']) => {
    if (!key) return;
    let direction: 'ascending' | 'descending' = 'ascending';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
      direction = 'descending';
    }
    setSortConfig({ key, direction });
  };

  const handleTransaction = async (
    item: SavingsItem,
    amountEnteredCAD: number,
    type: 'deposit' | 'withdraw'
  ) => {
    if (!user) return;
    try {
      const rate = getExchangeRateForItem(item, exchangeRate);
      const amount = item.currency === 'USD' ? amountEnteredCAD / rate : amountEnteredCAD;

      if (type === 'deposit') {
        await fundSinkingFund(item.id, amount);
        toast({
          title: 'Success!',
          description: `${formatCurrency(amount, item.currency)} deposited to "${item.name}".`,
        });
        if (item.totalCost && item.amount + amount >= item.totalCost) {
          setFundedItemPrompt({ ...item, amount: item.amount + amount });
        }
      } else {
        await withdrawFromSinkingFund(item.id, amount);
        toast({
          title: 'Success!',
          description: `${formatCurrency(amount, item.currency)} withdrawn from "${item.name}".`,
        });
      }
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Transaction failed.',
        variant: 'destructive',
      });
    }
  };

  const handleReset = async (item: SavingsItem) => {
    if (!user) return;
    try {
      await resetSinkingFund(item.id);
      toast({ title: 'Success!', description: `"${item.name}" has been reset.` });
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Could not reset the fund.',
        variant: 'destructive',
      });
    }
  };

  const handleTransfer = async (fromFundId: string, toFundId: string, amount: number) => {
    if (!user) return;
    try {
      await transferSinkingFund(fromFundId, toFundId, amount);
      toast({ title: 'Success!', description: 'Funds have been transferred.' });
      setIsTransferFormOpen(false);
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Could not complete transfer.',
        variant: 'destructive',
      });
    }
  };

  const renderLoadingSkeleton = () =>
    Array.from({ length: 4 }).map((_, i) => (
      <Skeleton key={`skeleton-fund-${i}`} className="h-10 w-full" />
    ));

  const kpis = useMemo(() => {
    let balance = 0;
    let goal = 0;
    let monthly = 0;
    let fundedCount = 0;
    let behindCount = 0;
    let linkedCount = 0;

    for (const item of adjustedItems) {
      const rate = getExchangeRateForItem(item, exchangeRate);
      balance += item.currency === 'USD' ? item.amount * rate : item.amount;
      goal += item.totalCost ? (item.currency === 'USD' ? item.totalCost * rate : item.totalCost) : 0;
      monthly += item.monthlyAmount
        ? item.currency === 'USD'
          ? item.monthlyAmount * rate
          : item.monthlyAmount
        : 0;

      const health = getFundingHealth(item);
      if (health.status === 'funded') fundedCount++;
      if (health.status === 'behind' || health.status === 'overdue') behindCount++;
      if ((subscriptionsByFundId[item.id] || []).length > 0) linkedCount++;
    }

    return { balance, goal, monthly, fundedCount, behindCount, linkedCount };
  }, [adjustedItems, exchangeRate, subscriptionsByFundId]);

  const groupedFunds = useMemo(() => {
    const groupMap: Record<string, { category: Category | null; items: SavingsItem[] }> = {};

    filteredItems.forEach(item => {
      const categoryId = item.categoryId || 'uncategorized';
      if (!groupMap[categoryId]) {
        const category = categories.find(c => c.id === item.categoryId) || null;
        groupMap[categoryId] = { category, items: [] };
      }
      groupMap[categoryId].items.push(item);
    });

    return Object.values(groupMap).sort((a, b) => {
      if (a.category === null) return 1;
      if (b.category === null) return -1;
      return a.category.name.localeCompare(b.category.name);
    });
  }, [filteredItems, categories]);

  const hasFilters = searchQuery.trim() !== '' || statusFilter !== 'all';

  const allCategoryKeys = useMemo(
    () => groupedFunds.map(g => g.category?.id || 'uncategorized'),
    [groupedFunds]
  );

  // Auto-expand matching groups when actively searching so results are visible immediately
  useEffect(() => {
    if (searchQuery.trim() !== '') {
      setOpenCategories(allCategoryKeys);
    }
  }, [searchQuery, allCategoryKeys]);

  const anyCategoryOpen = openCategories.length > 0;
  const handleToggleAllCategories = () => {
    if (anyCategoryOpen) {
      setOpenCategories([]);
    } else {
      setOpenCategories(allCategoryKeys);
    }
  };

  return (
    <>
      <SinkingFundForm
        open={isFormOpen}
        onOpenChange={handleFormOpenChange}
        addSavingsItem={addSavingsItem}
        updateSavingsItem={updateSavingsItem}
        editingItem={editingItem}
        prefillItem={prefillItem}
      />

      {/* Renewal Prompt Dialog — now respects recurrence (Quarterly/Semi-Annual/Annual/Bi-Annual) */}
      <AlertDialog
        open={!!fundedItemPrompt}
        onOpenChange={(open) => !open && setFundedItemPrompt(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Goal Reached!</AlertDialogTitle>
            <AlertDialogDescription>
              You have fully funded <strong>{fundedItemPrompt?.name}</strong>. Would you like to
              automatically advance the due date for the next{' '}
              {fundedItemPrompt?.recurrence && fundedItemPrompt.recurrence !== 'None'
                ? fundedItemPrompt.recurrence.toLowerCase()
                : 'annual'}{' '}
              cycle?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>No, Thanks</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (fundedItemPrompt) {
                  const newDueDate = fundedItemPrompt.dueDate
                    ? advanceDateByRecurrence(
                        fundedItemPrompt.dueDate,
                        fundedItemPrompt.recurrence,
                        fundedItemPrompt.primaryPaymentMonth,
                        fundedItemPrompt.secondaryPaymentMonth
                      )
                    : fundedItemPrompt.dueDate;

                  const previousCycles = [...(fundedItemPrompt.previousCycles || [])];
                  if (fundedItemPrompt.dueDate && fundedItemPrompt.totalCost) {
                    previousCycles.push({
                      dueDate: fundedItemPrompt.dueDate,
                      totalCost: fundedItemPrompt.totalCost,
                      goal: fundedItemPrompt.goal,
                    });
                  }

                  setEditingItem({
                    ...fundedItemPrompt,
                    dueDate: newDueDate,
                    previousCycles,
                  });
                  setIsFormOpen(true);
                }
              }}
            >
              Yes, Renew
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {sourceFund && (
        <SinkingFundTransferForm
          open={isTransferFormOpen}
          onOpenChange={setIsTransferFormOpen}
          sourceFund={sourceFund}
          allFunds={savingsItems}
          onConfirm={handleTransfer}
        />
      )}

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-3 no-print">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={goToPrevMonth}
            disabled={selectedMonth === currentMonth}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-base font-semibold w-36 text-center">
            {format(selectedMonthDate, 'MMMM yyyy')}
          </span>
          <Button variant="outline" size="icon" onClick={goToNextMonth}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/subscriptions">
              <Repeat className="mr-1.5 h-4 w-4" />
              Subscriptions
            </Link>
          </Button>
          <Button onClick={() => setIsFormOpen(true)}>
            <PlusCircle className="mr-2 h-4 w-4" />
            Add Sinking Fund
          </Button>
        </div>
      </div>

      {savingsItems.length > 0 && !isLoading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Total Saved Balance
              </CardTitle>
              <PiggyBank className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatCurrency(kpis.balance, 'CAD')}</div>
              <p className="text-xs text-muted-foreground mt-1">
                Across {adjustedItems.length} {adjustedItems.length === 1 ? 'fund' : 'funds'}
                {kpis.linkedCount > 0 ? ` · ${kpis.linkedCount} from subs` : ''}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Total Target Goal
              </CardTitle>
              <Target className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatCurrency(kpis.goal, 'CAD')}</div>
              <p className="text-xs text-muted-foreground mt-1">
                {kpis.goal > 0
                  ? `${Math.round(Math.min(100, (kpis.balance / kpis.goal) * 100))}% funded overall`
                  : 'Ongoing targets'}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Monthly — {format(selectedMonthDate, 'MMM yyyy')}
              </CardTitle>
              <TrendingUp className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-primary">
                {formatCurrency(kpis.monthly, 'CAD')}
                <span className="text-sm font-normal text-muted-foreground">/mo</span>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Feeds EFT to Sinking Funds
              </p>
            </CardContent>
          </Card>

          <Card className={kpis.behindCount > 0 ? 'border-amber-500/60 bg-amber-50/40 dark:bg-amber-950/20' : undefined}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Funding Health
              </CardTitle>
              {kpis.behindCount > 0 ? (
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              )}
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {kpis.behindCount > 0 ? `${kpis.behindCount} Behind` : 'On Track'}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {kpis.fundedCount} fully funded
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {!isLoading && (
        <UpcomingDueStrip
          items={adjustedItems}
          subscriptionsByFundId={subscriptionsByFundId}
          exchangeRate={exchangeRate}
          onEdit={handleEdit}
        />
      )}

      {savingsItems.length > 0 && (
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between mb-4 no-print">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search sinking funds, categories, subscriptions..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-[195px]">
                <SelectValue placeholder="Filter funds" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Funds</SelectItem>
                <SelectItem value="active">Active Only</SelectItem>
                <SelectItem value="inactive">Inactive Only</SelectItem>
                <SelectItem value="funded">Fully Funded</SelectItem>
                <SelectItem value="behind">Behind / Overdue</SelectItem>
                <SelectItem value="subscriptions">Linked to Subscriptions</SelectItem>
              </SelectContent>
            </Select>
            {allCategoryKeys.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-10"
                onClick={handleToggleAllCategories}
              >
                {anyCategoryOpen ? (
                  <>
                    <ChevronsDownUp className="h-4 w-4 mr-1.5" />
                    Collapse All
                  </>
                ) : (
                  <>
                    <ChevronsUpDown className="h-4 w-4 mr-1.5" />
                    Expand All
                  </>
                )}
              </Button>
            )}
            {hasFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                }}
              >
                <X className="h-4 w-4 mr-1" />
                Reset
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="rounded-lg border bg-card text-card-foreground shadow-sm">
        {isLoading || isLoadingCategories ? (
          <div className="p-4 space-y-4">{renderLoadingSkeleton()}</div>
        ) : groupedFunds.length > 0 ? (
          <Accordion
            type="multiple"
            className="w-full"
            value={openCategories}
            onValueChange={setOpenCategories}
          >
            {groupedFunds.map(({ category, items }) => {
              const categoryTotalMonthly = items.reduce((sum, item) => {
                const rate = getExchangeRateForItem(item, exchangeRate);
                const amount = item.monthlyAmount || 0;
                return sum + (item.currency === 'USD' ? amount * rate : amount);
              }, 0);
              const categoryTotalFunded = items.reduce((sum, item) => {
                const rate = getExchangeRateForItem(item, exchangeRate);
                const amount = item.amount || 0;
                return sum + (item.currency === 'USD' ? amount * rate : amount);
              }, 0);
              return (
                <AccordionItem
                  key={category?.id || 'uncategorized'}
                  value={category?.id || 'uncategorized'}
                >
                  <AccordionTrigger className="px-4 py-2.5 hover:bg-muted/50">
                    <div className="flex flex-wrap justify-between items-center gap-2 w-full pr-4">
                      <span className="font-semibold text-base">
                        {category?.name || 'Uncategorized'}{' '}
                        <span className="text-xs font-normal text-muted-foreground">
                          ({items.length})
                        </span>
                      </span>
                      <div className="flex gap-2 sm:gap-3">
                        <div className="bg-background border px-2.5 py-1 rounded-md flex gap-1.5 items-center text-xs sm:text-sm shadow-sm">
                          <span className="text-muted-foreground">Monthly:</span>
                          <span className="font-semibold text-primary">
                            {formatCurrency(categoryTotalMonthly, 'CAD')}
                          </span>
                        </div>
                        <div className="bg-background border px-2.5 py-1 rounded-md flex gap-1.5 items-center text-xs sm:text-sm shadow-sm">
                          <span className="text-muted-foreground">Saved:</span>
                          <span className="font-semibold">
                            {formatCurrency(categoryTotalFunded, 'CAD')}
                          </span>
                        </div>
                      </div>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="p-0">
                    <FundsTable
                      items={items}
                      sortConfig={sortConfig}
                      requestSort={requestSort}
                      handleEdit={handleEdit}
                      handleTransaction={handleTransaction}
                      handleReset={handleReset}
                      deleteSavingsItem={deleteSavingsItem}
                      updateSavingsItem={updateSavingsItem}
                      exchangeRate={exchangeRate}
                      onOpenTransfer={handleOpenTransferForm}
                      subscriptionsByFundId={subscriptionsByFundId}
                      syncingFundId={syncingFundId}
                      onSyncFromSubscription={handleSyncFromSubscription}
                      onToggleMilestoneCompleted={handleToggleMilestoneCompleted}
                    />
                  </AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>
        ) : (
          <div className="text-center p-16 text-muted-foreground">
            {savingsItems.length === 0
              ? 'No sinking funds created yet. Add one to get started!'
              : 'No sinking funds match your current search or filter.'}
          </div>
        )}
      </div>
    </>
  );
}
