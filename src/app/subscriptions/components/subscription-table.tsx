'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import {
  ArrowUpDown,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Layers,
  Link2,
  MoreHorizontal,
  PauseCircle,
  Pencil,
  PiggyBank,
  PlayCircle,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  SavingsItem,
  SubscriptionBillingFrequency,
  SubscriptionItem,
  SubscriptionSubItem,
} from '@/types';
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
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import { buildGoogleCalendarUrl } from '@/lib/subscription-calendar';
import { calculateMonthlyAmount, getExchangeRateForItem } from '@/app/savings/hooks/use-savings';
import {
  BILLING_FREQUENCIES,
  applyTax,
  formatCad,
  formatCurrency,
  getAnnualCostCad,
  getAnnualCostFromAmount,
  getCostInCad,
  getDaysUntilRenewal,
  getEffectiveStatus,
  getFrequencyShortLabel,
  getMonthlyCostCad,
  getMonthlyCostFromAmount,
  getNextRenewalDateForSubscription,
  getSubItemCostCad,
  getSubscriptionCategoryLabel,
  hasNonMonthlyBilling,
  hasSubItems,
  isBillableSubscription,
  isNonMonthlyFrequency,
  parseLocalDate,
} from '../lib/subscription-utils';

type SortKey =
  | 'serviceName'
  | 'billingFrequency'
  | 'nextRenewalDate'
  | 'costCad'
  | 'monthlyCostCad'
  | 'annualCostCad';

type GroupByOption = 'none' | 'frequency' | 'category' | 'account' | 'status';

interface SubscriptionTableProps {
  subscriptions: SubscriptionItem[];
  isLoading: boolean;
  accountMap: Record<string, string>;
  accounts: { id: string; name: string }[];
  categoryMap: Record<string, string>;
  categoryOptions: { name: string; count: number }[];
  selectedCategory: string;
  onCategoryChange: (category: string) => void;
  savingsMap: Record<string, SavingsItem>;
  exchangeRate: number;
  onEdit: (item: SubscriptionItem) => void;
  onMarkRenewed: (item: SubscriptionItem, subItemId?: string) => void;
  onTogglePause: (item: SubscriptionItem) => void;
  onOpenLinkDialog: (item: SubscriptionItem) => void;
  onDelete: (id: string) => void;
}

const FREQUENCY_ORDER: Record<SubscriptionBillingFrequency, number> = {
  Weekly: 1,
  'Bi-Weekly': 2,
  Monthly: 3,
  Quarterly: 4,
  'Semi-Annually': 5,
  Annually: 6,
  'Bi-Annually': 7,
};

function SortableHeader({
  column,
  label,
  sortConfig,
  requestSort,
  className,
}: {
  column: SortKey;
  label: string;
  sortConfig: { key: SortKey; direction: 'ascending' | 'descending' };
  requestSort: (key: SortKey) => void;
  className?: string;
}) {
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
}

export function SubscriptionTable({
  subscriptions,
  isLoading,
  accountMap,
  accounts,
  categoryMap,
  categoryOptions,
  selectedCategory,
  onCategoryChange,
  savingsMap,
  exchangeRate,
  onEdit,
  onMarkRenewed,
  onTogglePause,
  onOpenLinkDialog,
  onDelete,
}: SubscriptionTableProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [frequencyFilter, setFrequencyFilter] = useState<string>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [groupBy, setGroupBy] = useState<GroupByOption>('none');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [sortConfig, setSortConfig] = useState<{
    key: SortKey;
    direction: 'ascending' | 'descending';
  }>({ key: 'nextRenewalDate', direction: 'ascending' });
  const [deletingItem, setDeletingItem] = useState<SubscriptionItem | null>(null);

  const toggleExpanded = (id: string) => {
    setExpandedIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const requestSort = (key: SortKey) => {
    setSortConfig(prev =>
      prev.key === key && prev.direction === 'ascending'
        ? { key, direction: 'descending' }
        : { key, direction: 'ascending' }
    );
  };

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    statusFilter !== 'all' ||
    frequencyFilter !== 'all' ||
    accountFilter !== 'all' ||
    selectedCategory !== 'all';

  const clearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setFrequencyFilter('all');
    setAccountFilter('all');
    onCategoryChange('all');
  };

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = subscriptions.filter(sub => {
      const status = getEffectiveStatus(sub);
      if (statusFilter === 'billable' && !isBillableSubscription(sub)) return false;
      if (statusFilter !== 'all' && statusFilter !== 'billable' && status !== statusFilter) {
        return false;
      }

      if (frequencyFilter === 'non-monthly' && !hasNonMonthlyBilling(sub)) {
        return false;
      }
      if (frequencyFilter !== 'all' && frequencyFilter !== 'non-monthly') {
        const matchesFreq = hasSubItems(sub)
          ? sub.subItems!.some(si => si.billingFrequency === frequencyFilter)
          : sub.billingFrequency === frequencyFilter;
        if (!matchesFreq) return false;
      }

      if (accountFilter !== 'all' && sub.accountId !== accountFilter) return false;

      if (q) {
        const accountName = (accountMap[sub.accountId] || '').toLowerCase();
        const catName = getSubscriptionCategoryLabel(sub, categoryMap).toLowerCase();
        const notes = (sub.notes || '').toLowerCase();
        const subItemMatch = hasSubItems(sub)
          ? sub.subItems!.some(
              si =>
                si.name.toLowerCase().includes(q) ||
                (si.notes || '').toLowerCase().includes(q)
            )
          : false;
        if (
          !sub.serviceName.toLowerCase().includes(q) &&
          !accountName.includes(q) &&
          !catName.includes(q) &&
          !notes.includes(q) &&
          !subItemMatch
        ) {
          return false;
        }
      }

      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      let aVal: string | number = 0;
      let bVal: string | number = 0;

      switch (sortConfig.key) {
        case 'serviceName':
          aVal = a.serviceName.toLowerCase();
          bVal = b.serviceName.toLowerCase();
          break;
        case 'billingFrequency':
          aVal = FREQUENCY_ORDER[a.billingFrequency] || 99;
          bVal = FREQUENCY_ORDER[b.billingFrequency] || 99;
          break;
        case 'nextRenewalDate': {
          const aNext = getNextRenewalDateForSubscription(a);
          const bNext = getNextRenewalDateForSubscription(b);
          aVal = aNext ? parseLocalDate(aNext).getTime() : Number.MAX_SAFE_INTEGER;
          bVal = bNext ? parseLocalDate(bNext).getTime() : Number.MAX_SAFE_INTEGER;
          break;
        }
        case 'costCad':
          aVal = getCostInCad(a, exchangeRate);
          bVal = getCostInCad(b, exchangeRate);
          break;
        case 'monthlyCostCad':
          aVal = getMonthlyCostCad(a, exchangeRate);
          bVal = getMonthlyCostCad(b, exchangeRate);
          break;
        case 'annualCostCad':
          aVal = getAnnualCostCad(a, exchangeRate);
          bVal = getAnnualCostCad(b, exchangeRate);
          break;
      }

      if (aVal < bVal) return sortConfig.direction === 'ascending' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'ascending' ? 1 : -1;
      return 0;
    });

    return sorted;
  }, [
    subscriptions,
    searchQuery,
    statusFilter,
    frequencyFilter,
    accountFilter,
    sortConfig,
    accountMap,
    categoryMap,
    exchangeRate,
  ]);

  const groupedEntries = useMemo(() => {
    if (groupBy === 'none') {
      return [{ label: '', items: filteredAndSorted }];
    }

    const groups = new Map<string, SubscriptionItem[]>();
    for (const sub of filteredAndSorted) {
      let key = 'Other';
      if (groupBy === 'frequency') {
        key = hasSubItems(sub) ? 'Multi-Item Billers' : sub.billingFrequency;
      } else if (groupBy === 'category') {
        key = getSubscriptionCategoryLabel(sub, categoryMap);
      } else if (groupBy === 'account') {
        key = accountMap[sub.accountId] || 'Unassigned Account';
      } else if (groupBy === 'status') {
        const st = getEffectiveStatus(sub);
        key = st.charAt(0).toUpperCase() + st.slice(1);
      }

      const list = groups.get(key) || [];
      list.push(sub);
      groups.set(key, list);
    }

    const entries = Array.from(groups.entries()).map(([label, items]) => ({ label, items }));
    if (groupBy === 'frequency') {
      entries.sort(
        (a, b) =>
          (FREQUENCY_ORDER[a.label as SubscriptionBillingFrequency] || 99) -
          (FREQUENCY_ORDER[b.label as SubscriptionBillingFrequency] || 99)
      );
    } else {
      entries.sort((a, b) => a.label.localeCompare(b.label));
    }
    return entries;
  }, [filteredAndSorted, groupBy, categoryMap, accountMap]);

  const billableTotals = useMemo(() => {
    return filteredAndSorted.reduce(
      (acc, sub) => {
        if (!isBillableSubscription(sub)) return acc;
        acc.monthly += getMonthlyCostCad(sub, exchangeRate);
        acc.annual += getAnnualCostCad(sub, exchangeRate);
        return acc;
      },
      { monthly: 0, annual: 0 }
    );
  }, [filteredAndSorted, exchangeRate]);

  const renderStatusBadge = (statusInput?: string) => {
    const status = statusInput || 'active';
    if (status === 'active') return null;
    if (status === 'trial') {
      return (
        <Badge className="text-[10px] px-1.5 py-0 bg-purple-100 text-purple-800 hover:bg-purple-100 dark:bg-purple-900/40 dark:text-purple-200">
          Trial
        </Badge>
      );
    }
    if (status === 'paused') {
      return (
        <Badge variant="outline" className="text-[10px] px-1.5 py-0 text-amber-700 border-amber-400">
          Paused
        </Badge>
      );
    }
    return (
      <Badge variant="outline" className="text-[10px] px-1.5 py-0 text-muted-foreground">
        Cancelled
      </Badge>
    );
  };

  const renderDateAndCountdown = (
    dateStr?: string,
    isBillable: boolean = true,
    autoRenew: boolean = true,
    subtitle?: string
  ) => {
    if (!dateStr) return <span className="text-muted-foreground">-</span>;
    const days = getDaysUntilRenewal(dateStr);
    const formatted = format(parseLocalDate(dateStr), 'MMM d, yyyy');

    let countdown: JSX.Element | null = null;
    if (isBillable && days !== null) {
      if (days < 0) {
        countdown = (
          <Badge variant="destructive" className="text-[10px] px-1.5 py-0 mt-0.5">
            Overdue {Math.abs(days)}d
          </Badge>
        );
      } else if (days === 0) {
        countdown = (
          <Badge variant="destructive" className="text-[10px] px-1.5 py-0 mt-0.5">
            Today
          </Badge>
        );
      } else if (days <= 7) {
        countdown = (
          <Badge className="text-[10px] px-1.5 py-0 mt-0.5 bg-amber-500 text-white hover:bg-amber-500">
            In {days}d
          </Badge>
        );
      } else if (days <= 30) {
        countdown = (
          <span className="text-[11px] text-muted-foreground block mt-0.5">In {days}d</span>
        );
      }
    }

    return (
      <div>
        <div className="text-sm whitespace-nowrap">{formatted}</div>
        {subtitle && (
          <div className="text-[11px] text-muted-foreground truncate max-w-[150px]" title={subtitle}>
            {subtitle}
          </div>
        )}
        <div className="flex items-center gap-1 flex-wrap">
          {countdown}
          {!autoRenew && isBillable && (
            <Badge variant="outline" className="text-[10px] px-1 py-0 mt-0.5 text-muted-foreground">
              Manual
            </Badge>
          )}
        </div>
      </div>
    );
  };

  const renderSubItemRow = (parent: SubscriptionItem, subItem: SubscriptionSubItem) => {
    const parentInactive = !isBillableSubscription(parent);
    const itemStatus = getEffectiveStatus(subItem);
    const isInactive = parentInactive || itemStatus === 'paused' || itemStatus === 'cancelled';
    const costCad = getSubItemCostCad(parent, subItem, exchangeRate);
    const monthlyCad = getMonthlyCostFromAmount(costCad, subItem.billingFrequency);
    const annualCad = getAnnualCostFromAmount(costCad, subItem.billingFrequency);
    const isIrregular = isNonMonthlyFrequency(subItem.billingFrequency);

    return (
      <TableRow
        key={`${parent.id}-${subItem.id}`}
        className={cn('bg-muted/25 hover:bg-muted/40', isInactive && 'opacity-60')}
      >
        <TableCell className="pl-10">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-sm font-medium">{subItem.name}</span>
            {renderStatusBadge(itemStatus)}
          </div>
          {subItem.notes && (
            <p className="text-xs text-muted-foreground line-clamp-1 max-w-[260px]">
              {subItem.notes}
            </p>
          )}
        </TableCell>
        <TableCell>
          <Badge variant={isIrregular ? 'outline' : 'secondary'} className="whitespace-nowrap text-[11px]">
            {getFrequencyShortLabel(subItem.billingFrequency)}
          </Badge>
        </TableCell>
        <TableCell>
          {renderDateAndCountdown(
            subItem.nextRenewalDate,
            !isInactive,
            subItem.autoRenew ?? parent.autoRenew ?? true
          )}
        </TableCell>
        <TableCell className="text-right whitespace-nowrap text-sm">
          <div>{formatCad(costCad)}</div>
          {parent.currency === 'USD' && (
            <div className="text-xs text-muted-foreground">
              {formatCurrency(applyTax(subItem.cost, parent.taxRate), 'USD')}
            </div>
          )}
        </TableCell>
        <TableCell className="text-right whitespace-nowrap text-sm">
          {isInactive ? <span className="text-muted-foreground">—</span> : formatCad(monthlyCad)}
        </TableCell>
        <TableCell className="text-right whitespace-nowrap text-sm text-muted-foreground">
          {isInactive ? '—' : formatCad(annualCad)}
        </TableCell>
        <TableCell className="text-right no-print">
          <div className="flex justify-end items-center gap-1">
            {!isInactive && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                title={`Mark "${subItem.name}" renewed`}
                onClick={() => onMarkRenewed(parent, subItem.id)}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            )}
            {subItem.nextRenewalDate && (
              <Button
                asChild
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                title={`Add "${subItem.name}" to Google Calendar`}
              >
                <a
                  href={buildGoogleCalendarUrl(parent, accountMap, categoryMap, exchangeRate, subItem)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                </a>
              </Button>
            )}
          </div>
        </TableCell>
      </TableRow>
    );
  };

  const renderRow = (item: SubscriptionItem) => {
    const status = getEffectiveStatus(item);
    const isInactive = status === 'paused' || status === 'cancelled';
    const isMulti = hasSubItems(item);
    const isExpanded = Boolean(expandedIds[item.id]) || (isMulti && searchQuery.trim().length > 0);
    const costCad = getCostInCad(item, exchangeRate);
    const monthlyCad = getMonthlyCostCad(item, exchangeRate);
    const annualCad = getAnnualCostCad(item, exchangeRate);
    const linkedFund = item.sinkingFundId ? savingsMap[item.sinkingFundId] : undefined;
    const isIrregular = hasNonMonthlyBilling(item);
    const categoryLabel = getSubscriptionCategoryLabel(item, categoryMap);

    const sortedSubItems = isMulti
      ? [...item.subItems!].sort((a, b) => a.nextRenewalDate.localeCompare(b.nextRenewalDate))
      : [];

    const activeSubItems = sortedSubItems.filter(isBillableSubscription);
    const soonestSub = activeSubItems[0] || sortedSubItems[0];
    const nextDate = isMulti ? soonestSub?.nextRenewalDate : item.nextRenewalDate;

    const uniqueFrequencies = isMulti
      ? Array.from(new Set((activeSubItems.length > 0 ? activeSubItems : sortedSubItems).map(si => si.billingFrequency)))
      : [item.billingFrequency];

    const freqLabel =
      uniqueFrequencies.length === 1
        ? getFrequencyShortLabel(uniqueFrequencies[0])
        : `Mixed (${sortedSubItems.length})`;

    // Compute actual catch-up monthly saving rate needed before the next renewal month
    let catchUpMonthlyCad: number | null = null;
    let catchUpNote: string | null = null;
    if (!isInactive && !isMulti && isNonMonthlyFrequency(item.billingFrequency)) {
      if (linkedFund) {
        const fundMonthly =
          calculateMonthlyAmount(linkedFund) * getExchangeRateForItem(linkedFund, exchangeRate);
        if (fundMonthly > 0 && Math.abs(fundMonthly - monthlyCad) > 0.5) {
          catchUpMonthlyCad = fundMonthly;
          catchUpNote = 'Fund';
        }
      } else if (nextDate) {
        const today = new Date();
        const due = parseLocalDate(nextDate);
        let startYear = today.getFullYear();
        let startMonth = today.getMonth();
        if (today.getDate() > 1) {
          startMonth += 1;
        }
        const monthsToSave = (due.getFullYear() - startYear) * 12 + (due.getMonth() - startMonth);
        if (monthsToSave > 0) {
          const needed = costCad / monthsToSave;
          if (Math.abs(needed - monthlyCad) > 0.5) {
            catchUpMonthlyCad = needed;
            catchUpNote = `Save (${monthsToSave} ${monthsToSave === 1 ? 'mo' : 'mos'})`;
          }
        }
      }
    }

    return (
      <React.Fragment key={item.id}>
        <TableRow className={cn(isInactive && 'opacity-60')}>
          <TableCell>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                {isMulti && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 -ml-1.5 shrink-0"
                    title={isExpanded ? 'Collapse items' : 'Expand items'}
                    onClick={() => toggleExpanded(item.id)}
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </Button>
                )}
                <button
                  type="button"
                  onClick={() => onEdit(item)}
                  className="font-medium hover:underline text-left"
                >
                  {item.serviceName}
                </button>
                {isMulti && (
                  <button
                    type="button"
                    onClick={() => toggleExpanded(item.id)}
                    className="inline-flex items-center"
                  >
                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0 gap-1 hover:bg-secondary/80">
                      <Layers className="h-2.5 w-2.5" />
                      {sortedSubItems.length} {sortedSubItems.length === 1 ? 'item' : 'items'}
                    </Badge>
                  </button>
                )}
                {renderStatusBadge(status)}
                {categoryLabel !== 'Uncategorized' && (
                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-normal">
                    {categoryLabel}
                  </Badge>
                )}
                {item.manageUrl && (
                  <a
                    href={item.manageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Manage / cancel subscription"
                    className="text-muted-foreground hover:text-primary"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
              <div className={cn('flex items-center gap-2 flex-wrap text-xs text-muted-foreground', isMulti && 'pl-6')}>
                {item.accountId && accountMap[item.accountId] && (
                  <span>{accountMap[item.accountId]}</span>
                )}
                {linkedFund && (
                  <Link
                    href={`/sinking-funds/${linkedFund.id}`}
                    className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    <PiggyBank className="h-3 w-3" />
                    {linkedFund.name}
                  </Link>
                )}
              </div>
              {item.notes && (
                <p
                  className={cn('text-xs text-muted-foreground line-clamp-1 max-w-[280px]', isMulti && 'pl-6')}
                  title={item.notes}
                >
                  {item.notes}
                </p>
              )}
            </div>
          </TableCell>
          <TableCell>
            <Badge variant={isIrregular ? 'default' : 'secondary'} className="whitespace-nowrap">
              {freqLabel}
            </Badge>
          </TableCell>
          <TableCell>
            {renderDateAndCountdown(
              nextDate,
              !isInactive,
              isMulti ? (soonestSub?.autoRenew ?? true) : (item.autoRenew ?? true),
              isMulti && soonestSub ? `Next: ${soonestSub.name}` : undefined
            )}
          </TableCell>
          <TableCell className="text-right whitespace-nowrap">
            <div className="font-medium">{formatCad(costCad)}</div>
            {isMulti ? (
              <div className="text-[11px] text-muted-foreground">
                across {activeSubItems.length} active
                {item.taxRate ? ` · incl. ${item.taxRate}% tax` : ''}
              </div>
            ) : (
              <>
                {item.currency === 'USD' && (
                  <div className="text-xs text-muted-foreground">
                    {formatCurrency(applyTax(item.cost, item.taxRate), 'USD')}
                  </div>
                )}
                {item.taxRate ? (
                  <div className="text-[11px] text-muted-foreground">incl. {item.taxRate}% tax</div>
                ) : null}
              </>
            )}
          </TableCell>
          <TableCell className="text-right whitespace-nowrap font-medium">
            {isInactive ? (
              <span className="text-muted-foreground">—</span>
            ) : (
              <div>
                <div>{formatCad(monthlyCad)}</div>
                {catchUpMonthlyCad !== null && catchUpNote && (
                  <div
                    className="text-[11px] font-normal text-emerald-700 dark:text-emerald-400"
                    title="Monthly saving amount needed before the renewal month (vs. steady 12-month annualized cost)"
                  >
                    {catchUpNote}: {formatCad(catchUpMonthlyCad)}
                  </div>
                )}
              </div>
            )}
          </TableCell>
          <TableCell className="text-right whitespace-nowrap text-muted-foreground">
            {isInactive ? '—' : formatCad(annualCad)}
          </TableCell>
          <TableCell className="text-right no-print">
            <div className="flex justify-end items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                title="Edit Subscription"
                onClick={() => onEdit(item)}
              >
                <Pencil className="h-4 w-4" />
              </Button>
              {!isInactive && !isMulti && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  title="Mark Renewed (advance next date)"
                  onClick={() => onMarkRenewed(item)}
                >
                  <RefreshCw className="h-4 w-4" />
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8" title="More actions">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem onSelect={() => onEdit(item)}>
                    <Pencil className="mr-2 h-4 w-4" />
                    {isMulti ? 'Edit Biller & Items' : 'Edit Subscription'}
                  </DropdownMenuItem>
                  {isMulti && (
                    <DropdownMenuItem onSelect={() => toggleExpanded(item.id)}>
                      <Layers className="mr-2 h-4 w-4" />
                      {isExpanded ? 'Hide Sub-Items' : 'Show Sub-Items'}
                    </DropdownMenuItem>
                  )}
                  {!isInactive && !isMulti && (
                    <DropdownMenuItem onSelect={() => onMarkRenewed(item)}>
                      <RefreshCw className="mr-2 h-4 w-4" />
                      Mark Renewed
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => onOpenLinkDialog(item)}>
                    <Link2 className="mr-2 h-4 w-4" />
                    {linkedFund ? 'Change Linked Fund' : 'Link Sinking Fund'}
                  </DropdownMenuItem>
                  {!isMulti && item.nextRenewalDate && (
                    <DropdownMenuItem asChild>
                      <a
                        href={buildGoogleCalendarUrl(item, accountMap, categoryMap, exchangeRate)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <CalendarPlus className="mr-2 h-4 w-4" />
                        Add to Google Calendar
                      </a>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => onTogglePause(item)}>
                    {status === 'paused' || status === 'cancelled' ? (
                      <>
                        <PlayCircle className="mr-2 h-4 w-4" />
                        Resume Subscription
                      </>
                    ) : (
                      <>
                        <PauseCircle className="mr-2 h-4 w-4" />
                        Pause Subscription
                      </>
                    )}
                  </DropdownMenuItem>
                  {item.manageUrl && (
                    <DropdownMenuItem asChild>
                      <a href={item.manageUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="mr-2 h-4 w-4" />
                        Open Billing Page
                      </a>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onSelect={() => setDeletingItem(item)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </TableCell>
        </TableRow>
        {isMulti && isExpanded && sortedSubItems.map(si => renderSubItemRow(item, si))}
      </React.Fragment>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between no-print">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search services, domains, cards, notes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={selectedCategory} onValueChange={onCategoryChange}>
            <SelectTrigger className="w-[175px]">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {categoryOptions.map(opt => (
                <SelectItem key={opt.name} value={opt.name}>
                  {opt.name} ({opt.count})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={frequencyFilter} onValueChange={setFrequencyFilter}>
            <SelectTrigger className="w-[165px]">
              <SelectValue placeholder="Frequency" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Frequencies</SelectItem>
              <SelectItem value="non-monthly">Non-Monthly Only</SelectItem>
              {BILLING_FREQUENCIES.map(f => (
                <SelectItem key={f.value} value={f.value}>
                  {f.shortLabel}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-[145px]">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="billable">Active &amp; Trial</SelectItem>
              <SelectItem value="active">Active Only</SelectItem>
              <SelectItem value="trial">Trials Only</SelectItem>
              <SelectItem value="paused">Paused</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>

          <Select value={accountFilter} onValueChange={setAccountFilter}>
            <SelectTrigger className="w-[165px]">
              <SelectValue placeholder="Account" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Accounts</SelectItem>
              {accounts.map(acc => (
                <SelectItem key={acc.id} value={acc.id}>
                  {acc.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={groupBy} onValueChange={(v) => setGroupBy(v as GroupByOption)}>
            <SelectTrigger className="w-[155px]">
              <SelectValue placeholder="Group by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Group: None</SelectItem>
              <SelectItem value="frequency">Group: Frequency</SelectItem>
              <SelectItem value="category">Group: Category</SelectItem>
              <SelectItem value="account">Group: Account</SelectItem>
              <SelectItem value="status">Group: Status</SelectItem>
            </SelectContent>
          </Select>

          {hasActiveFilters && (
            <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
              <X className="h-4 w-4 mr-1" />
              Reset
            </Button>
          )}
        </div>
      </div>

      <div className="rounded-lg border bg-card text-card-foreground shadow-sm overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="group">
              <SortableHeader column="serviceName" label="Service" sortConfig={sortConfig} requestSort={requestSort} />
              <SortableHeader column="billingFrequency" label="Frequency" sortConfig={sortConfig} requestSort={requestSort} />
              <SortableHeader column="nextRenewalDate" label="Next Renewal" sortConfig={sortConfig} requestSort={requestSort} />
              <SortableHeader column="costCad" label="Cycle Cost" sortConfig={sortConfig} requestSort={requestSort} className="text-right" />
              <SortableHeader column="monthlyCostCad" label="Monthly (CAD)" sortConfig={sortConfig} requestSort={requestSort} className="text-right" />
              <SortableHeader column="annualCostCad" label="Annual (CAD)" sortConfig={sortConfig} requestSort={requestSort} className="text-right" />
              <TableHead className="w-[128px] text-right no-print">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <TableRow key={`skeleton-${i}`}>
                  <TableCell colSpan={7}>
                    <Skeleton className="h-10 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : filteredAndSorted.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-28 text-center text-muted-foreground">
                  {subscriptions.length === 0
                    ? 'No subscriptions tracked yet. Add your first subscription to get started!'
                    : 'No subscriptions match your current filters.'}
                </TableCell>
              </TableRow>
            ) : (
              groupedEntries.map(group => {
                const groupMonthly = group.items
                  .filter(isBillableSubscription)
                  .reduce((s, item) => s + getMonthlyCostCad(item, exchangeRate), 0);
                const groupAnnual = group.items
                  .filter(isBillableSubscription)
                  .reduce((s, item) => s + getAnnualCostCad(item, exchangeRate), 0);

                return (
                  <FragmentGroup
                    key={group.label || 'all'}
                    label={group.label}
                    count={group.items.length}
                    groupMonthly={groupMonthly}
                    groupAnnual={groupAnnual}
                  >
                    {group.items.map(renderRow)}
                  </FragmentGroup>
                );
              })
            )}
          </TableBody>
          {filteredAndSorted.length > 0 && (
            <TableFooter>
              <TableRow>
                <TableCell colSpan={4} className="text-right font-semibold">
                  Active Total ({filteredAndSorted.filter(isBillableSubscription).length} shown)
                </TableCell>
                <TableCell className="text-right font-bold">
                  {formatCad(billableTotals.monthly)}/mo
                </TableCell>
                <TableCell className="text-right font-bold">
                  {formatCad(billableTotals.annual)}/yr
                </TableCell>
                <TableCell className="no-print" />
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </div>

      <AlertDialog open={Boolean(deletingItem)} onOpenChange={(open) => !open && setDeletingItem(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete &ldquo;{deletingItem?.serviceName}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. This will permanently delete this subscription{deletingItem && hasSubItems(deletingItem) ? ` and all ${deletingItem.subItems!.length} of its renewal items` : ''} (any linked Sinking Fund will remain intact).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deletingItem) {
                  onDelete(deletingItem.id);
                  setDeletingItem(null);
                }
              }}
              className={cn(buttonVariants({ variant: 'destructive' }))}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function FragmentGroup({
  label,
  count,
  groupMonthly,
  groupAnnual,
  children,
}: {
  label: string;
  count: number;
  groupMonthly: number;
  groupAnnual: number;
  children: React.ReactNode;
}) {
  if (!label) return <>{children}</>;
  return (
    <>
      <TableRow className="bg-muted/50 hover:bg-muted/50">
        <TableCell colSpan={4} className="py-2 font-semibold text-sm">
          {label} <span className="text-muted-foreground font-normal">({count})</span>
        </TableCell>
        <TableCell className="py-2 text-right text-xs font-semibold text-muted-foreground">
          {formatCad(groupMonthly)}/mo
        </TableCell>
        <TableCell className="py-2 text-right text-xs font-semibold text-muted-foreground">
          {formatCad(groupAnnual)}/yr
        </TableCell>
        <TableCell className="py-2 no-print" />
      </TableRow>
      {children}
    </>
  );
}
