'use client';

import React, { useMemo, useState } from 'react';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Edit2, ChevronDown, ChevronRight, PlusCircle, Calendar } from 'lucide-react';
import { cn, generateUUID } from '@/lib/utils';
import { format, addMonths, subMonths } from 'date-fns';
import type { BudgetItem, SubscriptionItem } from '@/types';
import type { PulledDateInfo } from './budget-breakdown-form';

const SINKING_FUNDS_CATEGORY_ID = 'KbWSJVpQRZBOTmu8HxjI';

export type PaymentDateSource = 'Worksheet' | 'Sub' | 'PA' | 'Transfer' | null;

export interface ResolvedPaymentDate {
  date: string; // 'yyyy-MM-dd'
  source: PaymentDateSource;
}

function parseLocalDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length !== 3) return null;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  if (Number.isNaN(year) || Number.isNaN(month) || Number.isNaN(day)) return null;
  return new Date(year, month, day);
}

function formatDisplayPaymentDate(dateStr: string, selectedMonth?: string): string {
  const d = parseLocalDate(dateStr);
  if (!d) return dateStr;
  const selectedYear = selectedMonth ? parseInt(selectedMonth.split('-')[0], 10) : new Date().getFullYear();
  return d.getFullYear() === selectedYear ? format(d, 'MMM d') : format(d, 'MMM d, yyyy');
}

function projectSubscriptionDateForMonth(sub: SubscriptionItem, selectedMonth: string): string | null {
  if (!sub.nextRenewalDate) return null;
  const dateOnly = sub.nextRenewalDate.split('T')[0];
  const parts = dateOnly.split('-');
  if (parts.length !== 3) return null;
  if (sub.billingFrequency === 'Monthly') {
    const dayNum = parseInt(parts[2], 10);
    const [yStr, mStr] = selectedMonth.split('-');
    const year = parseInt(yStr, 10);
    const monthNum = parseInt(mStr, 10);
    if (!Number.isNaN(year) && !Number.isNaN(monthNum) && !Number.isNaN(dayNum)) {
      const maxDay = new Date(year, monthNum, 0).getDate();
      const clampedDay = Math.min(Math.max(1, dayNum), maxDay);
      return `${selectedMonth}-${String(clampedDay).padStart(2, '0')}`;
    }
  }
  return dateOnly;
}

export interface PulledDatesIndex {
  byCategoryAndName: Map<string, ResolvedPaymentDate>;
  byDebtId: Map<string, ResolvedPaymentDate>;
  byDebtName: Map<string, ResolvedPaymentDate>;
  byCategoryFallback: Map<string, Array<{ date: string; source: PaymentDateSource; label: string }>>;
}

export function buildPulledDatesIndex(
  overviewBudgetItems: BudgetItem[] = [],
  subscriptions: SubscriptionItem[] = [],
  selectedMonth: string = format(new Date(), 'yyyy-MM')
): PulledDatesIndex {
  const byCategoryAndName = new Map<string, ResolvedPaymentDate>();
  const byDebtId = new Map<string, ResolvedPaymentDate>();
  const byDebtName = new Map<string, ResolvedPaymentDate>();
  const byCategoryFallback = new Map<string, Array<{ date: string; source: PaymentDateSource; label: string }>>();

  const currentMonthItems = overviewBudgetItems.filter(i => !i.isNextMonthView);

  // 1. Debt Worksheet items (virtual debt items)
  currentMonthItems
    .filter(i => i.type === 'Debt Payments' && i.date)
    .forEach(item => {
      const dateOnly = item.date.split('T')[0];
      const entry: ResolvedPaymentDate = { date: dateOnly, source: 'Worksheet' };
      const debtId = (item as any).debtId as string | undefined;
      if (debtId) byDebtId.set(debtId, entry);
      if (item.description) byDebtName.set(item.description.trim().toLowerCase(), entry);
    });

  // 2. Active Subscriptions (non-sinking-fund, linked to a budget category)
  subscriptions
    .filter(sub => sub.budgetCategoryId && !sub.sinkingFundId && sub.status !== 'cancelled' && sub.status !== 'paused')
    .forEach(sub => {
      const projected = projectSubscriptionDateForMonth(sub, selectedMonth);
      if (!projected || !sub.budgetCategoryId) return;
      const key = `${sub.budgetCategoryId}::${sub.serviceName.trim().toLowerCase()}`;
      byCategoryAndName.set(key, { date: projected, source: 'Sub' });
    });

  // 3. Pre-Authorized Payments (Chequing)
  currentMonthItems
    .filter(i => i.type === 'Pre-Authorized Payments' && i.budgetCategoryId && i.date)
    .forEach(item => {
      const dateOnly = item.date.split('T')[0];
      const catId = item.budgetCategoryId!;
      const key = `${catId}::${item.description.trim().toLowerCase()}`;
      if (!byCategoryAndName.has(key)) {
        byCategoryAndName.set(key, { date: dateOnly, source: 'PA' });
      }
      const list = byCategoryFallback.get(catId) || [];
      list.push({ date: dateOnly, source: 'PA', label: item.description });
      byCategoryFallback.set(catId, list);
    });

  // 4. Sinking Funds Transfer
  const sfTransfer = currentMonthItems.find(
    i => i.type === 'Transfers' && i.description === 'EFT to Sinking Funds' && i.date
  );
  if (sfTransfer) {
    const dateOnly = sfTransfer.date.split('T')[0];
    const list = byCategoryFallback.get(SINKING_FUNDS_CATEGORY_ID) || [];
    list.push({ date: dateOnly, source: 'Transfer', label: sfTransfer.description });
    byCategoryFallback.set(SINKING_FUNDS_CATEGORY_ID, list);
  }

  return { byCategoryAndName, byDebtId, byDebtName, byCategoryFallback };
}

export function getPulledDatesForCategory(
  categoryId: string,
  index: PulledDatesIndex,
  selectedMonth: string
): Record<string, PulledDateInfo> {
  const result: Record<string, PulledDateInfo> = {};
  const prefix = `${categoryId}::`;
  index.byCategoryAndName.forEach((val, key) => {
    if (key.startsWith(prefix)) {
      const subName = key.slice(prefix.length);
      result[subName] = {
        date: formatDisplayPaymentDate(val.date, selectedMonth),
        source:
          val.source === 'Sub'
            ? 'Subscriptions'
            : val.source === 'PA'
              ? 'PA Payments'
              : val.source === 'Worksheet'
                ? 'Debt Worksheet'
                : 'Transfers',
      };
    }
  });
  const fallbacks = index.byCategoryFallback.get(categoryId);
  if (fallbacks && fallbacks.length === 1) {
    const fb = fallbacks[0];
    result['*'] = {
      date: formatDisplayPaymentDate(fb.date, selectedMonth),
      source: fb.source === 'PA' ? 'PA Payments' : 'Transfers',
    };
  }
  return result;
}

function resolveSubItemPaymentDate(
  categoryId: string,
  sub: any,
  index: PulledDatesIndex
): ResolvedPaymentDate | null {
  const nameKey = (sub.name || '').trim().toLowerCase();

  // 1. Debt Worksheet synced item
  if (sub.isWorksheet || sub.debtId) {
    const liveDebt =
      (sub.debtId && index.byDebtId.get(sub.debtId)) ||
      index.byDebtName.get(nameKey);
    if (liveDebt) return liveDebt;
    if (sub.paymentDate) return { date: sub.paymentDate.split('T')[0], source: 'Worksheet' };
    return null;
  }

  const pulledByKey = index.byCategoryAndName.get(`${categoryId}::${nameKey}`);

  // 2. Explicit stored paymentDate (manual or synced from Subscriptions)
  if (sub.paymentDate) {
    const storedDate = sub.paymentDate.split('T')[0];
    if (pulledByKey && pulledByKey.source === 'Sub' && pulledByKey.date === storedDate) {
      return pulledByKey;
    }
    return { date: storedDate, source: null };
  }

  // 3. Live pulled date from Subscriptions or PA Payments
  if (pulledByKey) return pulledByKey;

  // 4. Sinking Funds transfer fallback
  if (categoryId === SINKING_FUNDS_CATEGORY_ID) {
    const sfFallback = index.byCategoryFallback.get(SINKING_FUNDS_CATEGORY_ID);
    if (sfFallback && sfFallback.length > 0) {
      return { date: sfFallback[0].date, source: sfFallback[0].source };
    }
  }

  return null;
}

const SOURCE_TOOLTIP: Record<Exclude<PaymentDateSource, null>, string> = {
  Worksheet: 'Synced from Debt Worksheet',
  Sub: 'Synced from Subscriptions',
  PA: 'Pulled from PA Payments (Chequing)',
  Transfer: 'Pulled from Budget Overview Transfers',
};

function PaymentDateCell({
  resolved,
  extraCount = 0,
  tooltip,
  selectedMonth,
  compact = false,
}: {
  resolved: ResolvedPaymentDate | null;
  extraCount?: number;
  tooltip?: string;
  selectedMonth: string;
  compact?: boolean;
}) {
  if (!resolved) {
    return <span className="text-muted-foreground/45 text-xs select-none">—</span>;
  }

  const label = formatDisplayPaymentDate(resolved.date, selectedMonth);
  const titleText =
    tooltip ||
    (resolved.source ? `${label} — ${SOURCE_TOOLTIP[resolved.source]}` : `Payment date: ${label}`);

  return (
    <div className="inline-flex items-center gap-1.5 flex-wrap" title={titleText}>
      <span className={cn("inline-flex items-center gap-1 whitespace-nowrap", compact ? "text-xs text-muted-foreground" : "text-xs font-medium text-foreground/85")}>
        <Calendar className="h-3 w-3 text-muted-foreground shrink-0" />
        {label}
      </span>
      {extraCount > 0 && (
        <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 font-normal text-muted-foreground">
          +{extraCount}
        </Badge>
      )}
      {extraCount === 0 && resolved.source && (
        <Badge
          variant="secondary"
          className={cn(
            "text-[9px] px-1.5 py-0 h-4 font-normal",
            resolved.source === 'Worksheet' && "bg-amber-100/80 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
          )}
        >
          {resolved.source}
        </Badge>
      )}
    </div>
  );
}

interface BudgetTableProps {
  budgetItems: any[];
  categories: any[];
  transactions: any[];
  accounts: any[];
  overviewBudgetItems?: BudgetItem[];
  subscriptions?: SubscriptionItem[];
  selectedMonth?: string;
  isLoading: boolean;
  onEditBreakdown: (category: any) => void;
  onEditTransaction: (transaction: any, initialData?: any) => void;
  onUpdateBudget: (categoryId: string, amount: number) => void;
  onCopyCategory: (categoryId: string) => void;
  onCopyToNextMonth: (item: any) => void;
  view: 'current' | 'next' | 'previous';
  groupBy: 'category' | 'source';
  onApplyBudget: (categoryId: string, categoryName: string, amount: number) => void;
}

export function BudgetTable({
  budgetItems,
  categories,
  transactions,
  accounts,
  overviewBudgetItems = [],
  subscriptions = [],
  selectedMonth = format(new Date(), 'yyyy-MM'),
  isLoading,
  onEditBreakdown,
  onEditTransaction,
  view,
  groupBy
}: BudgetTableProps) {

  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});

  const pulledDatesIndex = useMemo(
    () => buildPulledDatesIndex(overviewBudgetItems, subscriptions, selectedMonth),
    [overviewBudgetItems, subscriptions, selectedMonth]
  );

  const resolveCategorySummaryDate = (row: any): { resolved: ResolvedPaymentDate | null; extraCount: number; tooltip?: string } => {
    const entries: Array<{ label: string; resolved: ResolvedPaymentDate }> = [];
    const breakdown: any[] = Array.isArray(row.rawItem?.breakdown) ? row.rawItem.breakdown : [];

    if (breakdown.length > 0) {
      breakdown.forEach((sub: any) => {
        const res = resolveSubItemPaymentDate(row.id, sub, pulledDatesIndex);
        if (res) {
          entries.push({ label: sub.name || row.name, resolved: res });
        }
      });
    }

    if (entries.length === 0) {
      const fallbacks = pulledDatesIndex.byCategoryFallback.get(row.id);
      if (fallbacks && fallbacks.length > 0) {
        fallbacks.forEach(fb => {
          entries.push({ label: fb.label, resolved: { date: fb.date, source: fb.source } });
        });
      }
    }

    if (entries.length === 0) {
      return { resolved: null, extraCount: 0 };
    }

    entries.sort((a, b) => a.resolved.date.localeCompare(b.resolved.date));
    const uniqueDates = Array.from(new Set(entries.map(e => e.resolved.date)));

    if (uniqueDates.length === 1) {
      return { resolved: entries[0].resolved, extraCount: 0 };
    }

    const tooltip = entries
      .map(e => `${e.label}: ${formatDisplayPaymentDate(e.resolved.date, selectedMonth)}`)
      .join('\n');

    return {
      resolved: entries[0].resolved,
      extraCount: uniqueDates.length - 1,
      tooltip,
    };
  };

  // Map data and calculate totals per category
  const tableData = useMemo(() => {
    const rawMapped = categories.map(category => {
      // Find the parent category if this category has a parentId
      const parentCat = category.parentId 
        ? categories.find(c => c.id === category.parentId)
        : null;

      // Find the budget item for this category
      const budgetItem = budgetItems.find(item => 
        item.categoryId === category.id || item.category === category.name
      );

      // Safe Mapping for amount/budgeted
      const budgeted = budgetItem?.budgeted ?? budgetItem?.amount ?? 0;
      
      // Calculate actual spent from transactions for this category
      const actualSpent = transactions
        .filter(tx => tx.splits?.some((split: any) => split.categoryId === category.id))
        .reduce((sum, tx) => {
          const splitAmount = tx.splits
            .filter((split: any) => split.categoryId === category.id)
            .reduce((s: number, split: any) => s + split.amount, 0);
          return sum + splitAmount;
        }, 0);

      const remaining = budgeted - actualSpent;
      const progress = budgeted > 0 ? (actualSpent / budgeted) * 100 : 0;

      // Inherit paymentMethod from parent category if not set
      const resolvedPaymentMethod = category.paymentMethod || parentCat?.paymentMethod || 'none';

      return {
        ...category,
        name: category.name, // Keep base name clean
        parentName: parentCat ? parentCat.name : null,
        paymentMethod: resolvedPaymentMethod,
        budgeted,
        actualSpent,
        remaining,
        progress: Math.min(progress, 100),
        rawItem: budgetItem // keep reference for editing
      };
    });

    // Recursive helper to get total budgeted for a category and all its descendants
    const getRecursiveBudgeted = (catId: string): number => {
      const direct = rawMapped.find(c => c.id === catId)?.budgeted || 0;
      const children = rawMapped.filter(c => c.parentId === catId);
      return direct + children.reduce((sum, child) => sum + getRecursiveBudgeted(child.id), 0);
    };

    const getRecursiveActual = (catId: string): number => {
      const direct = rawMapped.find(c => c.id === catId)?.actualSpent || 0;
      const children = rawMapped.filter(c => c.parentId === catId);
      return direct + children.reduce((sum, child) => sum + getRecursiveActual(child.id), 0);
    };

    // Roll up children totals to parent categories, and flag parents
    return rawMapped.map(category => {
      const children = rawMapped.filter(c => c.parentId === category.id);
      const hasChildren = children.length > 0;

      if (hasChildren) {
        const budgeted = children.reduce((sum, child) => sum + getRecursiveBudgeted(child.id), 0);
        const actualSpent = children.reduce((sum, child) => sum + getRecursiveActual(child.id), 0);
        const remaining = budgeted - actualSpent;
        const progress = budgeted > 0 ? (actualSpent / budgeted) * 100 : 0;

        return {
          ...category,
          budgeted,
          actualSpent,
          remaining,
          progress: Math.min(progress, 100),
          hasChildren: true
        };
      }

      return {
        ...category,
        hasChildren: false
      };
    });
  }, [categories, budgetItems, transactions]);

  // Group table data: by parent category if groupBy === 'category', or by payment source if groupBy === 'source'
  const groupedData = useMemo(() => {
    const groups: { [key: string]: any[] } = {};

    if (groupBy === 'source') {
      const primaryAccounts = ['libro chequing', 'wealthsimple mastercard', 'eq bank mastercard', 'eq card', 'eq mastercard'];
      
      // Initialize groups for all accounts
      accounts.forEach(acc => {
        groups[acc.name] = [];
      });
      groups['Other'] = [];

      const flattenedRows: any[] = [];

      tableData.forEach(row => {
        if (row.hasChildren) return; // Exclude parent categories from source view
        
        const hasBreakdown = row.rawItem?.breakdown && row.rawItem.breakdown.length > 0;
        if (hasBreakdown) {
          row.rawItem.breakdown.forEach((sub: any) => {
            const subActualSpent = transactions
              .filter(tx => tx.splits?.some((split: any) => split.categoryId === row.id && split.budgetItemName === sub.name))
              .reduce((sum, tx) => {
                const splitAmount = tx.splits
                  .filter((split: any) => split.categoryId === row.id && split.budgetItemName === sub.name)
                  .reduce((s: number, split: any) => s + split.amount, 0);
                return sum + splitAmount;
              }, 0);

            const subBudgeted = sub.amount || 0;
            const subRemaining = subBudgeted - subActualSpent;
            const subProgress = subBudgeted > 0 ? (subActualSpent / subBudgeted) * 100 : 0;
            const subPm = sub.paymentMethod || row.paymentMethod || 'Other';

            flattenedRows.push({
              id: `${row.id}-${sub.name}`,
              name: sub.name,
              categoryName: row.name,
              parentName: row.parentName,
              budgeted: subBudgeted,
              actualSpent: subActualSpent,
              remaining: subRemaining,
              progress: Math.min(subProgress, 100),
              paymentMethod: subPm,
              rawItem: row.rawItem,
              subItem: sub,
              isSubItem: true,
              parentCategory: row
            });
          });
        } else {
          flattenedRows.push({
            ...row,
            isSubItem: false
          });
        }
      });

      flattenedRows.forEach(row => {
        const rawPm = row.paymentMethod;
        const pmClean = (!rawPm || rawPm === 'undefined' || rawPm === 'none') ? null : rawPm;
        const matchingAccount = pmClean 
          ? accounts.find(acc => acc.name.toLowerCase() === pmClean.toLowerCase())
          : null;

        if (matchingAccount) {
          groups[matchingAccount.name].push(row);
        } else {
          groups['Other'].push(row);
        }
      });

      // Filter groups: always show primary accounts, show others only if they contain items
      return Object.keys(groups).sort((a, b) => {
        if (a === 'Other') return 1;
        if (b === 'Other') return -1;
        return a.localeCompare(b);
      })
      .map(key => ({
        name: key,
        type: 'source',
        parentRow: null,
        rows: groups[key]
      }))
      .filter(group => {
        if (group.name === 'Other') {
          return group.rows.length > 0;
        }
        const isPrimary = primaryAccounts.includes(group.name.toLowerCase());
        const hasCategories = group.rows.length > 0;
        return isPrimary || hasCategories;
      });

    } else {
      // groupBy === 'category': Group by Parent Category
      // Helper to walk up the category parent tree to find the root parent category
      const getRootParent = (cat: any) => {
        let current = cat;
        while (current.parentId && current.parentId !== 'null' && current.parentId !== 'undefined') {
          const parent = tableData.find(c => c.id === current.parentId);
          if (!parent) break;
          current = parent;
        }
        return current;
      };

      // 1. Identify all parent categories (categories that have no parent)
      const parents = tableData.filter(c => !c.parentId || c.parentId === 'null' || c.parentId === 'undefined');

      parents.forEach(p => {
        groups[p.name] = [];
      });

      // 2. Put subcategories under their root parents
      tableData.forEach(row => {
        const isRoot = !row.parentId || row.parentId === 'null' || row.parentId === 'undefined';
        if (isRoot) {
          // Top-level categories without children are leaf rows in their own group
          if (!row.hasChildren) {
            groups[row.name] = groups[row.name] || [];
            groups[row.name].push(row);
          }
          return;
        }
        if (row.hasChildren) return; // Middle-tier parents are also headers/non-editable, they don't list as rows

        const rootParent = getRootParent(row);
        if (rootParent) {
          groups[rootParent.name] = groups[rootParent.name] || [];
          groups[rootParent.name].push(row);
        } else {
          groups['Other'] = groups['Other'] || [];
          groups['Other'].push(row);
        }
      });

      // Sort category groups: alphabetical
      return Object.keys(groups)
        .sort((a, b) => a.localeCompare(b))
        .map(key => {
          const parentRow = tableData.find(c => c.name === key);
          return {
            name: key,
            type: 'category',
            parentRow: parentRow || null,
            rows: groups[key]
          };
        })
        .filter(group => group.rows.length > 0 || (group.parentRow && group.parentRow.hasChildren));
    }
  }, [tableData, accounts, groupBy, transactions]);

  const getAccountBalance = (accountName: string) => {
    const account = accounts.find(acc => acc.name.toLowerCase() === accountName.toLowerCase());
    if (!account) return null;
    return account.balance ?? 0;
  };

  const handleEditClick = (row: any) => {
    if (row.isSubItem) {
      onEditBreakdown(row.parentCategory);
    } else {
      onEditBreakdown(row);
    }
  };

  const handleCreateTransaction = ({
    description,
    amount,
    categoryId,
    budgetItemName,
    paymentMethod,
    paymentDate,
  }: {
    description: string;
    amount: number;
    categoryId: string;
    budgetItemName?: string;
    paymentMethod?: string;
    paymentDate?: string | null;
  }) => {
    let matchedAccountId = '';
    if (paymentMethod && paymentMethod !== 'none' && paymentMethod !== 'Other') {
      const matchedAccount = accounts.find(
        acc => acc.name.toLowerCase() === paymentMethod.toLowerCase()
      );
      if (matchedAccount) {
        matchedAccountId = matchedAccount.id;
      }
    }

    const initialAmount = Math.max(0, amount);

    const getTargetDate = () => {
      if (paymentDate && paymentDate.startsWith(selectedMonth)) {
        return paymentDate.split('T')[0];
      }
      if (view === 'next') {
        return `${format(addMonths(new Date(), 1), 'yyyy-MM')}-01`;
      }
      if (view === 'previous') {
        return `${format(subMonths(new Date(), 1), 'yyyy-MM')}-01`;
      }
      return format(new Date(), 'yyyy-MM-dd');
    };

    const initialData = {
      description,
      payee: description,
      amount: initialAmount,
      date: getTargetDate(),
      sourceAccountId: matchedAccountId,
      splits: [
        {
          id: generateUUID(),
          type: 'expense' as const,
          amount: initialAmount,
          categoryId: categoryId,
          budgetItemName: budgetItemName || '',
        },
      ],
    };

    onEditTransaction(null, initialData);
  };

  if (isLoading) {
    return <div className="p-8 text-center text-muted-foreground">Loading budget data...</div>;
  }

  // Helper function to render category rows and their breakdown sub-items
  const renderCategoryRow = (row: any, indentClass: string, allRows: any[], parentGroupName: string) => {
    const hasBreakdown = row.rawItem?.breakdown && row.rawItem.breakdown.length > 0;
    const isBreakdownExpanded = !!expandedRows[`breakdown-${row.id}`];

    const handleToggleBreakdown = (e: React.MouseEvent) => {
      e.stopPropagation();
      setExpandedRows(prev => ({ ...prev, [`breakdown-${row.id}`]: !prev[`breakdown-${row.id}`] }));
    };

    const displayName = row.parentName && row.parentName !== parentGroupName
      ? `${row.parentName} > ${row.name}`
      : row.name;

    const categoryDateInfo = resolveCategorySummaryDate(row);

    return (
      <React.Fragment key={row.id}>
        <TableRow className="hover:bg-muted/30">
          <TableCell className={cn("font-medium", indentClass)}>
            <div className="flex items-center gap-1.5">
              {hasBreakdown ? (
                <Button variant="ghost" size="icon" className="h-6 w-6 p-0 hover:bg-muted" onClick={handleToggleBreakdown}>
                  {isBreakdownExpanded ? <ChevronDown className="h-4 w-4 text-primary" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                </Button>
              ) : (
                <span className="w-6" /> // Spacer to align text correctly
              )}
              <span>{displayName}</span>
            </div>
          </TableCell>
          <TableCell>
            <PaymentDateCell
              resolved={categoryDateInfo.resolved}
              extraCount={categoryDateInfo.extraCount}
              tooltip={categoryDateInfo.tooltip}
              selectedMonth={selectedMonth}
            />
          </TableCell>
          <TableCell>
             <div className="flex items-center gap-2">
               {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(row.budgeted)}
               {!row.hasChildren && (
                 <Button 
                   variant="ghost" 
                   size="icon" 
                   className="h-6 w-6 hover:bg-muted" 
                   onClick={() => handleEditClick(row)}
                 >
                   <Edit2 className="h-3 w-3" />
                 </Button>
               )}
             </div>
          </TableCell>
          <TableCell>
             {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(row.actualSpent)}
          </TableCell>
          <TableCell className={cn("font-medium", row.remaining < 0 ? "text-destructive" : "text-green-600")}>
             <div className="flex items-center justify-between gap-2">
               <span>{new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(row.remaining)}</span>
               {!row.hasChildren && (
                 <Button
                   variant="outline"
                   size="sm"
                   className="h-6 px-2 text-[11px] font-medium text-muted-foreground hover:text-primary hover:bg-primary/10 gap-1 border-dashed no-print"
                   onClick={(e) => {
                     e.stopPropagation();
                     handleCreateTransaction({
                       description: row.name,
                       amount: row.remaining > 0 ? row.remaining : row.budgeted,
                       categoryId: row.id,
                       paymentMethod: row.paymentMethod,
                       paymentDate: categoryDateInfo.extraCount === 0 ? categoryDateInfo.resolved?.date : null,
                     });
                   }}
                   title={`Create transaction for ${row.name}`}
                 >
                   <PlusCircle className="h-3.5 w-3.5" />
                   <span className="hidden sm:inline">Add Tx</span>
                 </Button>
               )}
             </div>
          </TableCell>
        </TableRow>

        {/* Render breakdown sub-items if expanded */}
        {hasBreakdown && isBreakdownExpanded && row.rawItem.breakdown.map((sub: any) => {
          // Calculate actual spent for sub-item
          const subActualSpent = transactions
            .filter(tx => tx.splits?.some((split: any) => split.categoryId === row.id && split.budgetItemName === sub.name))
            .reduce((sum, tx) => {
              const splitAmount = tx.splits
                .filter((split: any) => split.categoryId === row.id && split.budgetItemName === sub.name)
                .reduce((s: number, split: any) => s + split.amount, 0);
              return sum + splitAmount;
            }, 0);

          const subBudgeted = sub.amount || 0;
          const subRemaining = subBudgeted - subActualSpent;
          const subResolvedDate = resolveSubItemPaymentDate(row.id, sub, pulledDatesIndex);

          return (
            <TableRow key={`${row.id}-sub-${sub.name}`} className="bg-muted/10 border-l-4 border-primary/20 hover:bg-muted/20">
              <TableCell className="pl-14 text-xs font-normal text-muted-foreground">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span>{sub.name}</span>
                    {sub.isWorksheet && (
                      <span className="text-[10px] text-amber-600 font-semibold">(Live Worksheet)</span>
                    )}
                    {sub.paymentMethod && sub.paymentMethod !== row.paymentMethod && (
                      <span className="text-[9px] text-primary/75 italic font-medium">({sub.paymentMethod})</span>
                    )}
                    {sub.notes && (
                      <span className="text-[10px] text-muted-foreground/75 italic font-light">— {sub.notes}</span>
                    )}
                  </div>
              </TableCell>
              <TableCell className="text-xs text-muted-foreground">
                <PaymentDateCell
                  resolved={subResolvedDate}
                  selectedMonth={selectedMonth}
                  compact
                />
              </TableCell>
              <TableCell className="text-xs text-muted-foreground">
                {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(subBudgeted)}
              </TableCell>
              <TableCell className="text-xs text-muted-foreground">
                {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(subActualSpent)}
              </TableCell>
              <TableCell className={cn("text-xs", subRemaining < 0 ? "text-destructive" : "text-green-600/85")}>
                <div className="flex items-center justify-between gap-2">
                  <span>{new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(subRemaining)}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-5 px-1.5 text-[10px] font-medium text-muted-foreground hover:text-primary hover:bg-primary/10 gap-1 border-dashed no-print"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCreateTransaction({
                        description: sub.name,
                        amount: subRemaining > 0 ? subRemaining : subBudgeted,
                        categoryId: row.id,
                        budgetItemName: sub.name,
                        paymentMethod: sub.paymentMethod || row.paymentMethod,
                        paymentDate: subResolvedDate?.date || null,
                      });
                    }}
                    title={`Create transaction for ${sub.name}`}
                  >
                    <PlusCircle className="h-3 w-3" />
                    <span className="hidden sm:inline">Add Tx</span>
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </React.Fragment>
    );
  };

  const showHeaders = Object.keys(expandedRows).some(key => key.startsWith('parent-') && expandedRows[key] === true);

  return (
    <div className="rounded-md border bg-card font-sans">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[250px]">{groupBy === 'source' ? 'Payment Source' : 'Category'}</TableHead>
            <TableHead className="w-[150px]">{showHeaders ? 'Payment Date' : ''}</TableHead>
            <TableHead>{showHeaders ? 'Budgeted' : ''}</TableHead>
            <TableHead>{showHeaders ? 'Actual' : ''}</TableHead>
            <TableHead>{showHeaders ? 'Remaining' : ''}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groupedData.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5} className="h-24 text-center">
                No categories found.
              </TableCell>
            </TableRow>
          ) : (
            groupedData.map((group) => {
              const balance = getAccountBalance(group.name);
              const isGroupExpanded = !!expandedRows[`parent-${group.name}`];

              return (
                <React.Fragment key={group.name}>
                  {/* Group Divider / Header */}
                  <TableRow className="bg-muted/50 hover:bg-muted/50 border-y border-muted">
                    <TableCell colSpan={5} className="py-2.5 px-4 font-bold text-sm text-primary">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 p-0 hover:bg-muted"
                            onClick={() => setExpandedRows(prev => ({ ...prev, [`parent-${group.name}`]: !prev[`parent-${group.name}`] }))}
                          >
                            {isGroupExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </Button>
                          <span>{group.name}</span>
                        </div>
                         {group.type === 'source' && (() => {
                           const totalBudgeted = group.rows.reduce((sum, r) => sum + r.budgeted, 0);
                           const totalActual = group.rows.reduce((sum, r) => sum + r.actualSpent, 0);
                           const available = balance !== null ? balance - (totalBudgeted - totalActual) : 0;
                           return (
                             <div className={cn(
                               "text-[11px] font-semibold text-muted-foreground bg-background px-3 py-1.5 border rounded-md no-print",
                               balance !== null ? "grid grid-cols-3 gap-2.5 w-[445px]" : "flex justify-between w-[445px]"
                             )}>
                               {balance !== null ? (
                                 <>
                                   <div className="flex justify-between items-center gap-1">
                                     <span className="text-muted-foreground/80">Balance:</span>
                                     <strong className={cn("font-bold text-primary whitespace-nowrap", balance < 0 && group.name.toLowerCase().includes('mastercard') ? "text-destructive" : "")}>
                                       {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(balance)}
                                     </strong>
                                   </div>
                                   <div className="flex justify-between items-center gap-1 border-l pl-2.5">
                                     <span className="text-muted-foreground/80">Assigned:</span>
                                     <strong className="text-primary font-bold whitespace-nowrap">
                                       {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(totalBudgeted)}
                                     </strong>
                                   </div>
                                   <div className="flex justify-between items-center gap-1 border-l pl-2.5">
                                     <span className="text-muted-foreground/80">Available:</span>
                                     <strong className={cn("font-bold whitespace-nowrap", available < 0 ? "text-destructive" : "text-green-600")}>
                                       {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(available)}
                                     </strong>
                                   </div>
                                 </>
                               ) : (
                                 <div className="flex justify-between items-center gap-1 w-full">
                                   <span className="text-muted-foreground/80">Assigned:</span>
                                   <strong className="text-primary font-bold whitespace-nowrap">
                                     {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(totalBudgeted)}
                                   </strong>
                                 </div>
                               )}
                             </div>
                           );
                         })()}
                        {group.type === 'category' && group.parentRow && (
                          <div className="grid grid-cols-3 gap-2.5 text-[11px] font-semibold text-muted-foreground bg-background px-3 py-1.5 border rounded-md w-[445px] no-print">
                            <div className="flex justify-between items-center gap-1">
                              <span className="text-muted-foreground/80">Budgeted:</span>
                              <span className="text-primary font-bold whitespace-nowrap">{new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(group.parentRow.budgeted)}</span>
                            </div>
                            <div className="flex justify-between items-center gap-1 border-l pl-2.5">
                              <span className="text-muted-foreground/80">Actual:</span>
                              <span className="text-primary font-bold whitespace-nowrap">{new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(group.parentRow.actualSpent)}</span>
                            </div>
                            <div className="flex justify-between items-center gap-1 border-l pl-2.5">
                              <span className="text-muted-foreground/80">Remaining:</span>
                              <span className={cn("font-bold whitespace-nowrap", group.parentRow.remaining < 0 ? "text-destructive" : "text-green-600")}>
                                {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(group.parentRow.remaining)}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                  {/* Category Rows inside Group */}
                  {isGroupExpanded && (
                    group.rows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="h-10 text-center text-xs text-muted-foreground italic pl-6">
                          No categories assigned to this group.
                        </TableCell>
                      </TableRow>
                    ) : (
                      group.rows.map((row) => {
                        if (groupBy === 'category') {
                          return renderCategoryRow(row, "pl-6", group.rows, group.name);
                        }
                        const sourceDateInfo = row.isSubItem
                          ? {
                              resolved: resolveSubItemPaymentDate(
                                row.parentCategory?.id,
                                row.subItem,
                                pulledDatesIndex
                              ),
                              extraCount: 0,
                              tooltip: undefined,
                            }
                          : resolveCategorySummaryDate(row);

                        return (
                          <TableRow key={row.id}>
                            <TableCell className="font-medium pl-6">
                              <div className="flex flex-col gap-1">
                                <span>{row.name}</span>
                                {row.isSubItem && (
                                  <span className="text-[10px] text-muted-foreground italic font-normal">
                                    ({row.categoryName})
                                  </span>
                                )}
                                {row.parentName && (
                                  <span className="text-[9px] text-primary/75 italic font-medium">
                                    {row.parentName}
                                  </span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>
                              <PaymentDateCell
                                resolved={sourceDateInfo.resolved}
                                extraCount={sourceDateInfo.extraCount}
                                tooltip={sourceDateInfo.tooltip}
                                selectedMonth={selectedMonth}
                              />
                            </TableCell>
                            <TableCell>
                               <div className="flex items-center gap-2">
                                 {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(row.budgeted)}
                                 <Button 
                                   variant="ghost" 
                                   size="icon" 
                                   className="h-6 w-6" 
                                   onClick={() => handleEditClick(row)}
                                 >
                                   <Edit2 className="h-3 w-3" />
                                 </Button>
                               </div>
                            </TableCell>
                            <TableCell>
                               {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(row.actualSpent)}
                            </TableCell>
                            <TableCell className={row.remaining < 0 ? "text-destructive font-medium" : "text-green-600 font-medium"}>
                               <div className="flex items-center justify-between gap-2">
                                 <span>{new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(row.remaining)}</span>
                                 <Button
                                   variant="outline"
                                   size="sm"
                                   className="h-5 px-1.5 text-[10px] font-medium text-muted-foreground hover:text-primary hover:bg-primary/10 gap-1 border-dashed no-print"
                                   onClick={(e) => {
                                     e.stopPropagation();
                                     const categoryId = row.isSubItem ? row.parentCategory?.id : row.id;
                                     const budgetItemName = row.isSubItem ? row.name : '';
                                     const description = row.name;
                                     handleCreateTransaction({
                                       description,
                                       amount: row.remaining > 0 ? row.remaining : row.budgeted,
                                       categoryId,
                                       budgetItemName,
                                       paymentMethod: row.paymentMethod,
                                       paymentDate: sourceDateInfo.extraCount === 0 ? sourceDateInfo.resolved?.date : null,
                                     });
                                   }}
                                   title={`Create transaction for ${row.name}`}
                                 >
                                   <PlusCircle className="h-3 w-3" />
                                   <span className="hidden sm:inline">Add Tx</span>
                                 </Button>
                               </div>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )
                  )}
                </React.Fragment>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
}