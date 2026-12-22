'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CalendarDays,
  CalendarPlus,
  List,
  PiggyBank,
  PlusCircle,
  Printer,
  Repeat,
  Tag,
  X,
} from 'lucide-react';
import type { SavingsItem, SubscriptionItem } from '@/types';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAccountDetails } from '@/hooks/use-account-details';
import { useMonthlyBudget } from '@/app/monthly-budget/hooks/use-monthly-budget';
import { useExchangeRate } from '@/hooks/use-exchange-rate';
import * as SavingsService from '@/services/savings-service';
import { useSubscriptions } from './hooks/use-subscriptions';
import { SubscriptionSummaryCards } from './components/subscription-summary-cards';
import { UpcomingRenewalsStrip } from './components/upcoming-renewals-strip';
import { SubscriptionTable } from './components/subscription-table';
import { RenewalCalendar } from './components/renewal-calendar';
import { SinkingFundReservePanel } from './components/sinking-fund-reserve-panel';
import { SubscriptionForm } from './components/subscription-form';
import { LinkSinkingFundDialog } from './components/link-sinking-fund-dialog';
import { CalendarSyncDialog } from './components/calendar-sync-dialog';
import { RenewSubscriptionDialog } from './components/renew-subscription-dialog';
import { getEffectiveStatus, getSubscriptionCategoryLabel } from './lib/subscription-utils';

export default function SubscriptionsPage() {
  const {
    subscriptions,
    isLoading,
    addSubscription,
    updateSubscription,
    markRenewed,
    markRenewedWithFund,
    syncLinkedFund,
    deleteSubscription,
  } = useSubscriptions();
  const { accounts } = useAccountDetails();
  const { categories } = useMonthlyBudget();
  const { exchangeRate } = useExchangeRate();

  const [savingsItems, setSavingsItems] = useState<SavingsItem[]>([]);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<SubscriptionItem | null>(null);
  const [linkingItem, setLinkingItem] = useState<SubscriptionItem | null>(null);
  const [renewingTarget, setRenewingTarget] = useState<{
    item: SubscriptionItem;
    subItemId?: string;
  } | null>(null);
  const [isCalendarSyncOpen, setIsCalendarSyncOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  const loadSavingsItems = useCallback(async () => {
    try {
      const items = await SavingsService.getSavingsItems('all');
      setSavingsItems(items);
    } catch (error) {
      console.error('Failed to fetch sinking funds:', error);
    }
  }, []);

  useEffect(() => {
    loadSavingsItems();
  }, [loadSavingsItems]);

  const accountMap = useMemo(
    () =>
      accounts.reduce((acc, item) => {
        acc[item.id] = item.name;
        return acc;
      }, {} as Record<string, string>),
    [accounts]
  );

  const categoryMap = useMemo(
    () =>
      categories.reduce((acc, item) => {
        acc[item.id] = item.name;
        return acc;
      }, {} as Record<string, string>),
    [categories]
  );

  const savingsMap = useMemo(
    () =>
      savingsItems.reduce((acc, item) => {
        acc[item.id] = item;
        return acc;
      }, {} as Record<string, SavingsItem>),
    [savingsItems]
  );

  const fundLinkCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const sub of subscriptions) {
      if (sub.sinkingFundId) {
        counts[sub.sinkingFundId] = (counts[sub.sinkingFundId] || 0) + 1;
      }
    }
    return counts;
  }, [subscriptions]);

  const categoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const sub of subscriptions) {
      const label = getSubscriptionCategoryLabel(sub, categoryMap);
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => {
        if (a.name === 'Uncategorized') return 1;
        if (b.name === 'Uncategorized') return -1;
        return a.name.localeCompare(b.name);
      });
  }, [subscriptions, categoryMap]);

  const activeCategory = useMemo(() => {
    if (selectedCategory === 'all') return 'all';
    const stillExists = categoryOptions.some(opt => opt.name === selectedCategory);
    return stillExists ? selectedCategory : 'all';
  }, [selectedCategory, categoryOptions]);

  const visibleSubscriptions = useMemo(() => {
    if (activeCategory === 'all') return subscriptions;
    return subscriptions.filter(
      sub => getSubscriptionCategoryLabel(sub, categoryMap) === activeCategory
    );
  }, [subscriptions, activeCategory, categoryMap]);

  const handleOpenAdd = () => {
    setEditingItem(null);
    setIsFormOpen(true);
  };

  const handleEdit = (item: SubscriptionItem) => {
    setEditingItem(item);
    setIsFormOpen(true);
  };

  const handleFormOpenChange = (open: boolean) => {
    setIsFormOpen(open);
    if (!open) {
      setEditingItem(null);
    }
  };

  const handleTogglePause = async (item: SubscriptionItem) => {
    const current = getEffectiveStatus(item);
    const nextStatus = current === 'paused' || current === 'cancelled' ? 'active' : 'paused';
    const isOneToOne =
      Boolean(item.sinkingFundId) && (fundLinkCounts[item.sinkingFundId!] || 0) === 1;
    await updateSubscription(item.id, { status: nextStatus }, { syncLinkedFund: isOneToOne });
    if (isOneToOne) {
      await loadSavingsItems();
    }
  };

  const handleUpdateSubscription = async (
    id: string,
    itemData: Partial<Omit<SubscriptionItem, 'id'>>,
    options?: { syncLinkedFund?: boolean }
  ) => {
    await updateSubscription(id, itemData, options);
    if (options?.syncLinkedFund) {
      await loadSavingsItems();
    }
  };

  const handleMarkRenewedRequest = async (item: SubscriptionItem, subItemId?: string) => {
    if (item.sinkingFundId && savingsMap[item.sinkingFundId]) {
      setRenewingTarget({ item, subItemId });
      return;
    }
    await markRenewed(item, subItemId);
  };

  const handleConfirmRenewWithFund = async (options: {
    withdrawFromFund: boolean;
    advanceFundDueDate: boolean;
  }) => {
    if (!renewingTarget) return;
    await markRenewedWithFund({
      item: renewingTarget.item,
      subItemId: renewingTarget.subItemId,
      withdrawFromFund: options.withdrawFromFund,
      advanceFundDueDate: options.advanceFundDueDate,
    });
    await loadSavingsItems();
  };

  const handleSyncFund = async (subscriptionId: string) => {
    const synced = await syncLinkedFund(subscriptionId);
    if (synced) {
      await loadSavingsItems();
    }
  };

  const handleLinkFund = async (subscriptionId: string, sinkingFundId: string | null) => {
    await updateSubscription(subscriptionId, {
      sinkingFundId,
      ...(sinkingFundId ? { includeInSinkingFund: true } : {}),
    });
    await loadSavingsItems();
  };

  const handleBulkLinkToFund = async (subscriptionIds: string[], sinkingFundId: string) => {
    await Promise.all(
      subscriptionIds.map(id =>
        updateSubscription(id, { sinkingFundId, includeInSinkingFund: true })
      )
    );
    await loadSavingsItems();
  };

  return (
    <div className="container mx-auto max-w-7xl p-4 md:p-8">
      <header className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <Button asChild variant="outline" size="sm">
            <Link href="/">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back to Home
            </Link>
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setIsCalendarSyncOpen(true)}>
            <CalendarPlus className="mr-2 h-4 w-4" />
            Sync to Calendar
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="mr-2 h-4 w-4" />
            Print
          </Button>
          <Button onClick={handleOpenAdd}>
            <PlusCircle className="mr-2 h-4 w-4" />
            Add Subscription
          </Button>
        </div>
      </header>

      <main>
        <div className="mb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold font-headline text-primary flex items-center gap-2.5">
              <Repeat className="h-7 w-7" />
              Subscriptions
            </h1>
            <p className="text-muted-foreground mt-1 max-w-2xl">
              Track monthly, quarterly, annual, and multi-year subscriptions in one place, catch upcoming renewals early, and plan your monthly set-aside reserves.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto no-print">
            <Tag className="h-4 w-4 text-muted-foreground shrink-0" />
            <Select value={activeCategory} onValueChange={setSelectedCategory}>
              <SelectTrigger className="w-[220px]">
                <SelectValue placeholder="All Categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">
                  All Categories ({subscriptions.length})
                </SelectItem>
                {categoryOptions.map(opt => (
                  <SelectItem key={opt.name} value={opt.name}>
                    {opt.name} ({opt.count})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {activeCategory !== 'all' && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 px-2.5 text-xs"
                onClick={() => setSelectedCategory('all')}
              >
                <X className="h-3.5 w-3.5 mr-1" />
                Clear
              </Button>
            )}
          </div>
        </div>

        <SubscriptionSummaryCards
          subscriptions={visibleSubscriptions}
          savingsItems={savingsItems}
          exchangeRate={exchangeRate}
        />

        <UpcomingRenewalsStrip
          subscriptions={visibleSubscriptions}
          savingsMap={savingsMap}
          accountMap={accountMap}
          categoryMap={categoryMap}
          exchangeRate={exchangeRate}
          onMarkRenewed={handleMarkRenewedRequest}
          onEdit={handleEdit}
        />

        <Tabs defaultValue="all" className="w-full">
          <TabsList className="grid w-full grid-cols-3 bg-secondary/50 mb-6 no-print h-auto">
            <TabsTrigger value="all" className="py-2">
              <List className="mr-2 h-4 w-4" />
              All Subscriptions
            </TabsTrigger>
            <TabsTrigger value="calendar" className="py-2">
              <CalendarDays className="mr-2 h-4 w-4" />
              12-Month Calendar
            </TabsTrigger>
            <TabsTrigger value="reserves" className="py-2">
              <PiggyBank className="mr-2 h-4 w-4" />
              Set-Aside &amp; Sinking Funds
            </TabsTrigger>
          </TabsList>

          <TabsContent value="all">
            <SubscriptionTable
              subscriptions={visibleSubscriptions}
              isLoading={isLoading}
              accountMap={accountMap}
              accounts={accounts}
              categoryMap={categoryMap}
              categoryOptions={categoryOptions}
              selectedCategory={activeCategory}
              onCategoryChange={setSelectedCategory}
              savingsMap={savingsMap}
              exchangeRate={exchangeRate}
              onEdit={handleEdit}
              onMarkRenewed={handleMarkRenewedRequest}
              onTogglePause={handleTogglePause}
              onOpenLinkDialog={setLinkingItem}
              onDelete={deleteSubscription}
            />
          </TabsContent>

          <TabsContent value="calendar">
            <RenewalCalendar
              subscriptions={visibleSubscriptions}
              accountMap={accountMap}
              categoryMap={categoryMap}
              exchangeRate={exchangeRate}
              onMarkRenewed={handleMarkRenewedRequest}
              onEdit={handleEdit}
            />
          </TabsContent>

          <TabsContent value="reserves">
            <SinkingFundReservePanel
              subscriptions={visibleSubscriptions}
              savingsMap={savingsMap}
              fundLinkCounts={fundLinkCounts}
              exchangeRate={exchangeRate}
              onOpenLinkDialog={setLinkingItem}
              onEdit={handleEdit}
              onSyncFund={handleSyncFund}
              onBulkLinkToFund={handleBulkLinkToFund}
              onSinkingFundsChanged={loadSavingsItems}
            />
          </TabsContent>
        </Tabs>
      </main>

      <SubscriptionForm
        open={isFormOpen}
        onOpenChange={handleFormOpenChange}
        addSubscription={addSubscription}
        updateSubscription={handleUpdateSubscription}
        editingItem={editingItem}
        savingsItems={savingsItems}
        fundLinkCounts={fundLinkCounts}
      />

      <LinkSinkingFundDialog
        open={Boolean(linkingItem)}
        onOpenChange={(open) => !open && setLinkingItem(null)}
        subscription={linkingItem}
        savingsItems={savingsItems}
        onLink={handleLinkFund}
        onSinkingFundsChanged={loadSavingsItems}
      />

      <RenewSubscriptionDialog
        open={Boolean(renewingTarget)}
        onOpenChange={(open) => !open && setRenewingTarget(null)}
        subscription={renewingTarget?.item || null}
        subItem={
          renewingTarget?.subItemId
            ? renewingTarget.item.subItems?.find(si => si.id === renewingTarget.subItemId)
            : undefined
        }
        linkedFund={
          renewingTarget?.item.sinkingFundId
            ? savingsMap[renewingTarget.item.sinkingFundId] || null
            : null
        }
        isSharedPool={
          Boolean(renewingTarget?.item.sinkingFundId) &&
          (fundLinkCounts[renewingTarget!.item.sinkingFundId!] || 0) > 1
        }
        onConfirm={handleConfirmRenewWithFund}
      />

      <CalendarSyncDialog
        open={isCalendarSyncOpen}
        onOpenChange={setIsCalendarSyncOpen}
        subscriptions={subscriptions}
        accountMap={accountMap}
        categoryMap={categoryMap}
        exchangeRate={exchangeRate}
      />
    </div>
  );
}
