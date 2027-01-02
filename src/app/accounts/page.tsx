'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { ArrowLeft, RotateCcw, SlidersHorizontal, Star, Sparkles } from 'lucide-react';
import { useAccountDetails } from '@/hooks/use-transferees';
import { useCommonAccounts } from '@/hooks/use-common-accounts';
import { useDebt } from '@/app/debt/hooks/use-debt';
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { CustomizeKeyAccountsDialog } from '@/app/budget/components/customize-key-accounts-dialog';
import { useToast } from '@/hooks/use-toast';
import { useMemo, useState, useCallback } from 'react';
import type { AccountDetails as AccountDetailsType } from '@/types';
import { cn } from '@/lib/utils';

type EnrichedAccount = AccountDetailsType & { debtBalance?: number };

const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
};

function getAccountDisplayBalance(account: EnrichedAccount) {
  return account.type === 'Credit' ? (account.debtBalance || 0) : (account.balance || 0);
}

function AccountCard({ account, showTypeBadge = false }: { account: EnrichedAccount; showTypeBadge?: boolean }) {
  const balance = getAccountDisplayBalance(account);
  const isCreditOwed = balance > 0 && account.type === 'Credit';
  const isIou = account.type === 'IOU';
  const isOwedToYou = isIou && balance > 0.005;
  const isYouOwe = isIou && balance < -0.005;

  return (
    <Link href={`/accounts/${account.id}`} className="block">
      <Card className="hover:bg-accent transition-colors h-full">
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
          <CardTitle className="text-sm font-medium truncate">{account.name}</CardTitle>
          {showTypeBadge && (
            <Badge variant="secondary" className="text-[10px] px-1.5 py-0 shrink-0 font-normal">
              {account.type}
            </Badge>
          )}
        </CardHeader>
        <CardContent>
          <div
            className={cn(
              'text-2xl font-bold tabular-nums',
              isCreditOwed && 'text-destructive',
              isOwedToYou && 'text-emerald-600 dark:text-emerald-400',
              isYouOwe && 'text-amber-600 dark:text-amber-400'
            )}
          >
            {isIou && isYouOwe ? '-' : ''}
            {formatCurrency(isIou ? Math.abs(balance) : balance)}
          </div>
          {isIou && (
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {isOwedToYou ? 'Owed to you' : isYouOwe ? 'You owe' : 'Settled up'}
            </p>
          )}
        </CardContent>
      </Card>
    </Link>
  );
}

export default function AccountsPage() {
  const { accounts, isLoading: isLoadingAccounts } = useAccountDetails();
  const { commonAccountIds, saveCommonAccounts, isLoading: isLoadingCommon } = useCommonAccounts();
  const { debts, isLoading: isLoadingDebts } = useDebt();
  const { toast } = useToast();
  const [isCustomizeOpen, setIsCustomizeOpen] = useState(false);

  const isLoading = isLoadingAccounts || isLoadingDebts || isLoadingCommon;

  const enrichedAccounts = useMemo<EnrichedAccount[]>(() => {
    return accounts.map(acc => {
      if (acc.type === 'Credit' && acc.linkedDebtId) {
        const linkedDebt = debts.find(d => d.id === acc.linkedDebtId);
        return { ...acc, debtBalance: linkedDebt?.balance || 0 };
      }
      return acc;
    });
  }, [accounts, debts]);

  const defaultCommonAccountIds = useMemo(() => {
    const preferredOrder = [
      'wealthsimple pap/clearing acct.',
      'wealthsimple spending',
      'wealthsimple (cc pap)',
      'wealthsimple sinking funds',
      'wealthsimple general savings',
      'splitwise',
    ];
    const byName = new Map(enrichedAccounts.map(a => [a.name.trim().toLowerCase(), a.id]));
    const matched = preferredOrder
      .map(name => byName.get(name))
      .filter((id): id is string => Boolean(id));
    if (matched.length > 0) return matched;
    return enrichedAccounts
      .filter(a => a.name.toLowerCase().includes('wealthsimple') || a.type === 'IOU')
      .map(a => a.id);
  }, [enrichedAccounts]);

  const activeCommonAccountIds = useMemo(() => {
    const validIds = new Set(enrichedAccounts.map(a => a.id));
    return commonAccountIds.filter(id => validIds.has(id));
  }, [commonAccountIds, enrichedAccounts]);

  const commonlyUsedAccounts = useMemo(() => {
    const map = new Map(enrichedAccounts.map(a => [a.id, a]));
    return activeCommonAccountIds
      .map(id => map.get(id))
      .filter((acc): acc is EnrichedAccount => Boolean(acc));
  }, [enrichedAccounts, activeCommonAccountIds]);

  const otherAccountGroups = useMemo(() => {
    const commonSet = new Set(activeCommonAccountIds);
    const remaining = enrichedAccounts.filter(a => !commonSet.has(a.id));

    const groups: { key: string; title: string; accounts: EnrichedAccount[]; subtotal: number }[] = [
      { key: 'Chequing', title: 'Chequing', accounts: [], subtotal: 0 },
      { key: 'Savings', title: 'Savings', accounts: [], subtotal: 0 },
      { key: 'Credit', title: 'Credit', accounts: [], subtotal: 0 },
      { key: 'Gift Card', title: 'Gift Cards', accounts: [], subtotal: 0 },
      { key: 'IOU', title: 'IOUs', accounts: [], subtotal: 0 },
    ];

    const byKey = new Map(groups.map(g => [g.key, g]));
    remaining.forEach(acc => {
      const group = byKey.get(acc.type);
      if (group) {
        group.accounts.push(acc);
        group.subtotal += getAccountDisplayBalance(acc);
      }
    });

    return groups.filter(g => g.accounts.length > 0);
  }, [enrichedAccounts, activeCommonAccountIds]);

  const totalOtherCount = useMemo(
    () => otherAccountGroups.reduce((sum, g) => sum + g.accounts.length, 0),
    [otherAccountGroups]
  );

  const handleSaveCommonAccounts = useCallback(
    async (nextIds: string[]) => {
      await saveCommonAccounts(nextIds);
      toast({
        title: 'Commonly used accounts updated',
        description: `Showing ${nextIds.length} ${nextIds.length === 1 ? 'card' : 'cards'} in Commonly Used.`,
      });
    },
    [saveCommonAccounts, toast]
  );

  const handleQuickPinDefaults = useCallback(async () => {
    if (defaultCommonAccountIds.length === 0) {
      setIsCustomizeOpen(true);
      return;
    }
    try {
      await handleSaveCommonAccounts(defaultCommonAccountIds);
    } catch {
      // Toast handled in hook
    }
  }, [defaultCommonAccountIds, handleSaveCommonAccounts]);

  const renderSkeleton = () => (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );

  return (
    <div className="container mx-auto max-w-6xl p-4 md:p-8">
      <header className="mb-8 flex justify-between items-center gap-2 flex-wrap">
        <Button asChild variant="outline">
          <Link href="/">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Home
          </Link>
        </Button>
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            asChild
            variant="outline"
            className="border-amber-500/40 text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/20"
          >
            <Link href="/settings?tab=backup">
              <RotateCcw className="mr-2 h-4 w-4" />
              Reset Balances / Fresh Start
            </Link>
          </Button>
          <Button asChild>
            <Link href="/settings">Manage Accounts</Link>
          </Button>
        </div>
      </header>

      <main className="space-y-8">
        <h1 className="text-3xl font-bold font-headline text-primary">Accounts Overview</h1>

        {isLoading ? (
          <div className="space-y-8">
            <div className="space-y-4">
              <Skeleton className="h-8 w-48" />
              {renderSkeleton()}
            </div>
            <div className="space-y-4">
              <Skeleton className="h-8 w-48" />
              {renderSkeleton()}
            </div>
          </div>
        ) : accounts.length === 0 ? (
          <Card>
            <CardHeader>
              <CardTitle>No Accounts Found</CardTitle>
              <CardDescription>
                Go to Settings to add your chequing, savings, and credit accounts.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : (
          <>
            {/* Commonly Used Cards Section */}
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Star className="h-5 w-5 text-amber-500 fill-amber-500/20" />
                  <h2 className="text-2xl font-bold text-primary">Commonly Used</h2>
                  {commonlyUsedAccounts.length > 0 && (
                    <Badge variant="secondary" className="text-xs font-normal">
                      {commonlyUsedAccounts.length}
                    </Badge>
                  )}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsCustomizeOpen(true)}
                >
                  <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />
                  Customize
                </Button>
              </div>

              {commonlyUsedAccounts.length > 0 ? (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {commonlyUsedAccounts.map(account => (
                    <AccountCard key={account.id} account={account} showTypeBadge />
                  ))}
                </div>
              ) : (
                <Card className="border-dashed bg-card/50">
                  <CardContent className="p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-sm font-medium">Pin your everyday accounts here</p>
                      <p className="text-xs text-muted-foreground">
                        Keep the cards you check most front and center while tucking the rest into the accordion below.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      {defaultCommonAccountIds.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={handleQuickPinDefaults}
                        >
                          <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                          Pin Wealthsimple &amp; Splitwise
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setIsCustomizeOpen(true)}
                      >
                        Choose Cards
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}
            </section>

            {/* All Other Accounts hidden in Accordion */}
            {otherAccountGroups.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                    {commonlyUsedAccounts.length > 0 ? 'Other Accounts' : 'All Accounts'} ({totalOtherCount})
                  </h2>
                </div>
                <Accordion type="multiple" className="w-full space-y-2">
                  {otherAccountGroups.map(group => (
                    <AccordionItem
                      key={group.key}
                      value={group.key}
                      className="border rounded-lg bg-card px-4"
                    >
                      <AccordionTrigger className="hover:no-underline py-3.5">
                        <div className="flex items-center justify-between w-full pr-3 gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="font-semibold text-base text-foreground">
                              {group.title}
                            </span>
                            <Badge variant="secondary" className="text-xs font-normal">
                              {group.accounts.length}
                            </Badge>
                          </div>
                          <span
                            className={cn(
                              'text-sm font-semibold tabular-nums',
                              group.key === 'Credit' && group.subtotal > 0
                                ? 'text-destructive'
                                : 'text-muted-foreground'
                            )}
                          >
                            {formatCurrency(group.subtotal)}
                          </span>
                        </div>
                      </AccordionTrigger>
                      <AccordionContent className="pt-1 pb-4">
                        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                          {group.accounts.map(account => (
                            <AccountCard key={account.id} account={account} />
                          ))}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
              </section>
            )}
          </>
        )}
      </main>

      <CustomizeKeyAccountsDialog
        open={isCustomizeOpen}
        onOpenChange={setIsCustomizeOpen}
        accounts={accounts}
        selectedIds={activeCommonAccountIds}
        defaultIds={defaultCommonAccountIds}
        onSave={handleSaveCommonAccounts}
        title="Customize Commonly Used Accounts"
        description="Choose which account cards appear in the Commonly Used section at the top of the Accounts page and set their display order. All other accounts stay tucked in the accordion below."
        saveLabel="Save Commonly Used"
      />
    </div>
  );
}
