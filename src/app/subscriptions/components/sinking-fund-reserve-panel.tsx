'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Layers,
  Link2,
  Pencil,
  PiggyBank,
  PlusCircle,
  RefreshCw,
} from 'lucide-react';
import type { SavingsItem, SubscriptionItem } from '@/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { calculateMonthlyAmount, getExchangeRateForItem } from '@/app/savings/hooks/use-savings';
import {
  detectSubscriptionFundDrift,
  getFundingHealth,
} from '@/app/savings/lib/sinking-fund-utils';
import { useAccountDetails } from '@/hooks/use-account-details';
import { useSinkingFundCategories } from '@/hooks/use-sinking-fund-categories';
import { useToast } from '@/hooks/use-toast';
import * as SavingsService from '@/services/savings-service';
import {
  applyTax,
  formatCad,
  formatCurrency,
  getAnnualCostCad,
  getCostInCad,
  getFrequencyShortLabel,
  getMonthlyCostCad,
  getMonthsUntilRenewal,
  getNextRenewalDateForSubscription,
  hasNonMonthlyBilling,
  hasSubItems,
  isBillableSubscription,
  parseLocalDate,
} from '../lib/subscription-utils';

interface SinkingFundReservePanelProps {
  subscriptions: SubscriptionItem[];
  savingsMap: Record<string, SavingsItem>;
  fundLinkCounts: Record<string, number>;
  exchangeRate: number;
  onOpenLinkDialog: (item: SubscriptionItem) => void;
  onEdit: (item: SubscriptionItem) => void;
  onSyncFund: (subscriptionId: string) => Promise<void>;
  onBulkLinkToFund: (subscriptionIds: string[], sinkingFundId: string) => Promise<void>;
  onSinkingFundsChanged: () => Promise<void>;
}

export function SinkingFundReservePanel({
  subscriptions,
  savingsMap,
  fundLinkCounts,
  exchangeRate,
  onOpenLinkDialog,
  onEdit,
  onSyncFund,
  onBulkLinkToFund,
  onSinkingFundsChanged,
}: SinkingFundReservePanelProps) {
  const { accounts } = useAccountDetails();
  const { categories: sfCategories } = useSinkingFundCategories();
  const { toast } = useToast();

  const [unlinkedOnly, setUnlinkedOnly] = useState(false);
  const [syncingSubId, setSyncingSubId] = useState<string | null>(null);
  const [isCombinedDialogOpen, setIsCombinedDialogOpen] = useState(false);
  const [combinedFundName, setCombinedFundName] = useState('Annual & Irregular Subscriptions');
  const [combinedAccountId, setCombinedAccountId] = useState('');
  const [combinedCategoryId, setCombinedCategoryId] = useState('none');
  const [isCreatingCombined, setIsCreatingCombined] = useState(false);

  const savingsAccounts = useMemo(
    () => accounts.filter(a => a.type === 'Savings'),
    [accounts]
  );

  const defaultSavingsAccountId = useMemo(() => {
    const eq = savingsAccounts.find(a => a.name.toLowerCase().includes('sinking'));
    return eq?.id || savingsAccounts[0]?.id || accounts[0]?.id || '';
  }, [savingsAccounts, accounts]);

  const reserveItems = useMemo(() => {
    return subscriptions
      .filter(isBillableSubscription)
      .filter(sub => sub.includeInSinkingFund ?? hasNonMonthlyBilling(sub))
      .map(sub => {
        const nextDate = getNextRenewalDateForSubscription(sub);
        const renewalCostCad = getCostInCad(sub, exchangeRate);
        const monthlySetAsideCad = getMonthlyCostCad(sub, exchangeRate);
        const annualCostCad = getAnnualCostCad(sub, exchangeRate);
        const monthsLeft = getMonthsUntilRenewal(nextDate);
        const linkedFund = sub.sinkingFundId ? savingsMap[sub.sinkingFundId] : undefined;
        const linkedCount = sub.sinkingFundId ? fundLinkCounts[sub.sinkingFundId] || 1 : 0;
        const isSharedPool = Boolean(linkedFund && linkedCount > 1);

        const fundRate = linkedFund ? getExchangeRateForItem(linkedFund, exchangeRate) : 1;
        const fundBalanceCad = linkedFund ? (linkedFund.amount || 0) * fundRate : 0;
        const fundTargetCad =
          linkedFund && linkedFund.totalCost
            ? linkedFund.totalCost * fundRate
            : renewalCostCad;
        const fundActualMonthlyCad = linkedFund
          ? calculateMonthlyAmount(linkedFund) * fundRate
          : 0;
        const progressPct =
          fundTargetCad > 0 ? Math.min(100, (fundBalanceCad / fundTargetCad) * 100) : 0;
        const health = linkedFund ? getFundingHealth(linkedFund) : null;
        const drift = detectSubscriptionFundDrift(sub, linkedFund, linkedCount);

        return {
          sub,
          nextDate,
          renewalCostCad,
          monthlySetAsideCad,
          annualCostCad,
          monthsLeft,
          linkedFund,
          linkedCount,
          isSharedPool,
          fundBalanceCad,
          fundTargetCad,
          fundActualMonthlyCad,
          progressPct,
          health,
          drift,
        };
      })
      .sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  }, [subscriptions, savingsMap, fundLinkCounts, exchangeRate]);

  // Shared pools: Sinking Funds linked to 2+ subscriptions
  const sharedPools = useMemo(() => {
    const byFund = new Map<
      string,
      {
        fund: SavingsItem;
        subs: SubscriptionItem[];
        combinedMonthlyCad: number;
        combinedAnnualCad: number;
        fundBalanceCad: number;
        fundActualMonthlyCad: number;
      }
    >();

    for (const row of reserveItems) {
      if (!row.linkedFund || !row.isSharedPool) continue;
      const existing = byFund.get(row.linkedFund.id);
      if (existing) {
        existing.subs.push(row.sub);
        existing.combinedMonthlyCad += row.monthlySetAsideCad;
        existing.combinedAnnualCad += row.annualCostCad;
      } else {
        byFund.set(row.linkedFund.id, {
          fund: row.linkedFund,
          subs: [row.sub],
          combinedMonthlyCad: row.monthlySetAsideCad,
          combinedAnnualCad: row.annualCostCad,
          fundBalanceCad: row.fundBalanceCad,
          fundActualMonthlyCad: row.fundActualMonthlyCad,
        });
      }
    }

    return Array.from(byFund.values());
  }, [reserveItems]);

  const unlinkedRows = useMemo(
    () => reserveItems.filter(r => !r.linkedFund),
    [reserveItems]
  );

  const visibleRows = useMemo(
    () => (unlinkedOnly ? unlinkedRows : reserveItems),
    [unlinkedOnly, unlinkedRows, reserveItems]
  );

  const totals = useMemo(() => {
    const uniqueFunds = new Map<string, { balanceCad: number; actualMonthlyCad: number }>();
    let totalMonthlySetAside = 0;
    let totalAnnualizedReserve = 0;
    let linkedCount = 0;
    let driftedCount = 0;

    for (const row of reserveItems) {
      totalMonthlySetAside += row.monthlySetAsideCad;
      totalAnnualizedReserve += row.annualCostCad;
      if (row.linkedFund) {
        linkedCount++;
        uniqueFunds.set(row.linkedFund.id, {
          balanceCad: row.fundBalanceCad,
          actualMonthlyCad: row.fundActualMonthlyCad,
        });
      }
      if (row.drift.isDrifted) {
        driftedCount++;
      }
    }

    let totalSavedAcrossLinked = 0;
    let totalActualMonthlyAcrossLinked = 0;
    uniqueFunds.forEach(v => {
      totalSavedAcrossLinked += v.balanceCad;
      totalActualMonthlyAcrossLinked += v.actualMonthlyCad;
    });

    return {
      totalMonthlySetAside,
      totalAnnualizedReserve,
      linkedCount,
      unlinkedCount: reserveItems.length - linkedCount,
      driftedCount,
      totalSavedAcrossLinked,
      totalActualMonthlyAcrossLinked,
    };
  }, [reserveItems]);

  const handleSyncClick = async (subId: string) => {
    try {
      setSyncingSubId(subId);
      await onSyncFund(subId);
    } finally {
      setSyncingSubId(null);
    }
  };

  const handleOpenCombinedDialog = () => {
    setCombinedFundName('Annual & Irregular Subscriptions');
    setCombinedAccountId(defaultSavingsAccountId);
    setCombinedCategoryId('none');
    setIsCombinedDialogOpen(true);
  };

  const handleCreateCombinedFund = async () => {
    if (!combinedFundName.trim() || !combinedAccountId || unlinkedRows.length === 0) return;
    try {
      setIsCreatingCombined(true);
      const monthlyCad = Math.round(
        unlinkedRows.reduce((s, r) => s + r.monthlySetAsideCad, 0) * 100
      ) / 100;
      const annualCad = Math.round(monthlyCad * 12 * 100) / 100;
      const todayStr = format(new Date(), 'yyyy-MM-dd');

      const newFundId = await SavingsService.addSavingsItem({
        name: combinedFundName.trim(),
        accountId: combinedAccountId,
        amount: 0,
        currency: 'CAD',
        exchangeRateType: 'current',
        goal: monthlyCad,
        isCustomGoal: true,
        totalCost: annualCad,
        dueDate: null,
        recurrence: 'Annually',
        categoryId: combinedCategoryId !== 'none' ? combinedCategoryId : null,
        status: 'active',
        activatedAt: todayStr,
      });

      await onSinkingFundsChanged();
      await onBulkLinkToFund(
        unlinkedRows.map(r => r.sub.id),
        newFundId
      );

      toast({
        title: 'Combined Sinking Fund created',
        description: `Created "${combinedFundName.trim()}" (${formatCad(monthlyCad)}/mo) and linked ${unlinkedRows.length} subscriptions.`,
      });
      setIsCombinedDialogOpen(false);
    } catch (error) {
      console.error('Failed to create combined fund:', error);
      toast({
        title: 'Error',
        description: 'Could not create combined Sinking Fund.',
        variant: 'destructive',
      });
    } finally {
      setIsCreatingCombined(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Steady Monthly Set-Aside
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCad(totals.totalMonthlySetAside)}/mo</div>
            <p className="text-xs text-muted-foreground mt-1">
              Covers {formatCad(totals.totalAnnualizedReserve)}/yr · Linked funds currently pulling{' '}
              <strong>{formatCad(totals.totalActualMonthlyAcrossLinked)}/mo</strong>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Linked Sinking Fund Coverage
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {totals.linkedCount} / {reserveItems.length}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {totals.unlinkedCount === 0
                ? 'All reserve subscriptions are linked'
                : `${totals.unlinkedCount} not yet linked`}
              {totals.driftedCount > 0 && (
                <span className="text-amber-700 dark:text-amber-400 font-medium">
                  {' '}· {totals.driftedCount} out of sync
                </span>
              )}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Saved in Linked Funds
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCad(totals.totalSavedAcrossLinked)}</div>
            <p className="text-xs text-muted-foreground mt-1">
              Combined CAD balance of linked Sinking Funds
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Shared Sinking Fund Pools */}
      {sharedPools.length > 0 && (
        <Card className="border-primary/30">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              Shared Sinking Fund Pools
            </CardTitle>
            <CardDescription>
              Multiple subscriptions sharing one umbrella Sinking Fund are evaluated together against the pool&apos;s combined annual need.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 md:grid-cols-2">
              {sharedPools.map(pool => {
                const pct =
                  pool.combinedAnnualCad > 0
                    ? Math.min(100, (pool.fundBalanceCad / pool.combinedAnnualCad) * 100)
                    : 0;
                const monthlyGap = pool.combinedMonthlyCad - pool.fundActualMonthlyCad;
                return (
                  <div key={pool.fund.id} className="rounded-lg border p-3.5 space-y-2 bg-card">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link
                          href={`/sinking-funds/${pool.fund.id}`}
                          className="font-semibold text-sm text-primary hover:underline"
                        >
                          {pool.fund.name}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          {pool.subs.length} subscriptions · {formatCad(pool.combinedAnnualCad)}/yr combined
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-sm">{formatCad(pool.fundBalanceCad)}</div>
                        <div className="text-[11px] text-muted-foreground">saved in pool</div>
                      </div>
                    </div>
                    <Progress value={pct} className="h-2" />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">
                        Needed: <strong>{formatCad(pool.combinedMonthlyCad)}/mo</strong> · Fund pacing:{' '}
                        <strong>{formatCad(pool.fundActualMonthlyCad)}/mo</strong>
                      </span>
                      {monthlyGap > 1 ? (
                        <Badge variant="outline" className="text-[11px] border-amber-500/60 text-amber-700 dark:text-amber-400">
                          Under-paced by {formatCad(monthlyGap)}/mo
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          Pacing On Track
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <CardTitle className="text-lg flex items-center gap-2">
                <PiggyBank className="h-5 w-5 text-primary" />
                Irregular &amp; Annual Reserve Planner
              </CardTitle>
              <CardDescription>
                Compare steady annualized set-asides with actual Sinking Fund catch-up pacing and keep linked funds in sync.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2 no-print">
              {unlinkedRows.length > 0 && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant={unlinkedOnly ? 'default' : 'outline'}
                    onClick={() => setUnlinkedOnly(prev => !prev)}
                  >
                    Unlinked Only ({unlinkedRows.length})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={handleOpenCombinedDialog}
                  >
                    <PlusCircle className="mr-1.5 h-4 w-4" />
                    Combine Unlinked into 1 Fund
                  </Button>
                </>
              )}
              <Button asChild variant="outline" size="sm">
                <Link href="/savings">
                  Open Sinking Funds
                  <ArrowUpRight className="ml-1.5 h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {visibleRows.length === 0 ? (
            <div className="text-center py-8 text-sm text-muted-foreground">
              {unlinkedOnly
                ? 'Every irregular subscription is linked to a Sinking Fund!'
                : 'No quarterly, annual, or reserve-tracked subscriptions yet. Toggle "Track in Monthly Set-Aside Planner" on any subscription to include it here.'}
            </div>
          ) : (
            <div className="rounded-md border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Subscription</TableHead>
                    <TableHead>Cycle</TableHead>
                    <TableHead>Next Renewal</TableHead>
                    <TableHead className="text-right">Renewal Cost</TableHead>
                    <TableHead className="text-right">Monthly Set-Aside</TableHead>
                    <TableHead className="min-w-[230px]">Sinking Fund</TableHead>
                    <TableHead className="text-right no-print">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleRows.map(({
                    sub,
                    nextDate,
                    renewalCostCad,
                    monthlySetAsideCad,
                    monthsLeft,
                    linkedFund,
                    linkedCount,
                    isSharedPool,
                    fundBalanceCad,
                    fundTargetCad,
                    fundActualMonthlyCad,
                    progressPct,
                    health,
                    drift,
                  }) => {
                    const showCatchUpDiff =
                      linkedFund &&
                      !isSharedPool &&
                      Math.abs(fundActualMonthlyCad - monthlySetAsideCad) > 0.5;

                    return (
                      <TableRow key={sub.id}>
                        <TableCell>
                          <button
                            type="button"
                            onClick={() => onEdit(sub)}
                            className="font-medium hover:underline text-left"
                          >
                            {sub.serviceName}
                          </button>
                          {hasSubItems(sub) && (
                            <div className="text-xs text-muted-foreground">
                              {sub.subItems!.length} renewal items
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">
                            {hasSubItems(sub) ? 'Multi-item' : getFrequencyShortLabel(sub.billingFrequency)}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="text-sm">{format(parseLocalDate(nextDate), 'MMM d, yyyy')}</div>
                          <div className="text-xs text-muted-foreground">
                            {monthsLeft === 0 ? 'This month' : `${monthsLeft} ${monthsLeft === 1 ? 'mo' : 'mos'} away`}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="font-medium">{formatCad(renewalCostCad)}</div>
                          {sub.currency === 'USD' && (
                            <div className="text-xs text-muted-foreground">
                              {formatCurrency(applyTax(sub.cost, sub.taxRate), 'USD')}
                            </div>
                          )}
                          {sub.taxRate ? (
                            <div className="text-[11px] text-muted-foreground">incl. {sub.taxRate}% tax</div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="font-semibold">{formatCad(monthlySetAsideCad)}/mo</div>
                          {showCatchUpDiff && (
                            <div className="text-[11px] text-muted-foreground" title="Actual monthly contribution calculated by Sinking Funds to hit the due date on time">
                              Fund pacing: {formatCad(fundActualMonthlyCad)}/mo
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          {linkedFund ? (
                            isSharedPool ? (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <Link
                                    href={`/sinking-funds/${linkedFund.id}`}
                                    className="font-medium text-xs text-primary hover:underline truncate max-w-[150px]"
                                  >
                                    {linkedFund.name}
                                  </Link>
                                  <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                                    Shared ({linkedCount})
                                  </Badge>
                                </div>
                                <div className="text-[11px] text-muted-foreground">
                                  See Shared Pool card above for combined progress
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <Link
                                    href={`/sinking-funds/${linkedFund.id}`}
                                    className="font-medium text-primary hover:underline truncate max-w-[140px]"
                                  >
                                    {linkedFund.name}
                                  </Link>
                                  <span className="shrink-0">
                                    {health?.status === 'funded' ? (
                                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0 text-emerald-700 dark:text-emerald-400">
                                        <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" /> Funded
                                      </Badge>
                                    ) : health?.status === 'behind' || health?.status === 'overdue' ? (
                                      <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-500/70 text-amber-700 dark:text-amber-400">
                                        Behind {formatCad(health.shortfall * getExchangeRateForItem(linkedFund, exchangeRate))}
                                      </Badge>
                                    ) : (
                                      <Badge variant="outline" className="text-[10px] px-1.5 py-0 text-emerald-700 dark:text-emerald-400 border-emerald-500/40">
                                        On Track
                                      </Badge>
                                    )}
                                  </span>
                                </div>
                                <Progress value={progressPct} className="h-1.5" />
                                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                                  <span>
                                    {formatCad(fundBalanceCad)} / {formatCad(fundTargetCad)}
                                  </span>
                                  {drift.isDrifted && (
                                    <button
                                      type="button"
                                      disabled={syncingSubId === sub.id}
                                      onClick={() => handleSyncClick(sub.id)}
                                      title={drift.reasons.join(' · ')}
                                      className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium hover:underline no-print"
                                    >
                                      <AlertTriangle className="h-3 w-3" />
                                      {syncingSubId === sub.id ? 'Syncing...' : 'Out of sync · Sync'}
                                    </button>
                                  )}
                                </div>
                              </div>
                            )
                          ) : (
                            <span className="text-xs text-muted-foreground">Not linked</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right no-print">
                          <div className="flex items-center justify-end gap-1">
                            {drift.isDrifted && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-amber-600"
                                title={`Sync Sinking Fund (${drift.reasons.join(', ')})`}
                                disabled={syncingSubId === sub.id}
                                onClick={() => handleSyncClick(sub.id)}
                              >
                                <RefreshCw className={`h-4 w-4 ${syncingSubId === sub.id ? 'animate-spin' : ''}`} />
                              </Button>
                            )}
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              title="Edit Subscription"
                              onClick={() => onEdit(sub)}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant={linkedFund ? 'ghost' : 'outline'}
                              className="h-8 text-xs"
                              onClick={() => onOpenLinkDialog(sub)}
                            >
                              <Link2 className="h-3.5 w-3.5 mr-1.5" />
                              {linkedFund ? 'Change' : 'Link / Create'}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={4} className="text-right font-semibold">
                      Total Steady Monthly Set-Aside
                    </TableCell>
                    <TableCell className="text-right font-bold">
                      {formatCad(
                        visibleRows.reduce((s, r) => s + r.monthlySetAsideCad, 0)
                      )}/mo
                    </TableCell>
                    <TableCell colSpan={2} />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create Combined Subscriptions Fund Dialog */}
      <Dialog open={isCombinedDialogOpen} onOpenChange={setIsCombinedDialogOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>Create Combined Subscriptions Sinking Fund</DialogTitle>
            <DialogDescription>
              Create one umbrella Sinking Fund for all {unlinkedRows.length} unlinked irregular subscriptions ({formatCad(unlinkedRows.reduce((s, r) => s + r.monthlySetAsideCad, 0))}/mo total) and link them automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="combined-sf-name">Sinking Fund Name</Label>
              <Input
                id="combined-sf-name"
                value={combinedFundName}
                onChange={(e) => setCombinedFundName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Savings Account</Label>
              <Select value={combinedAccountId} onValueChange={setCombinedAccountId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select savings account" />
                </SelectTrigger>
                <SelectContent>
                  {(savingsAccounts.length > 0 ? savingsAccounts : accounts).map(acc => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {sfCategories.length > 0 && (
              <div className="space-y-1.5">
                <Label>Sinking Fund Category (Optional)</Label>
                <Select value={combinedCategoryId} onValueChange={setCombinedCategoryId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Uncategorized" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Uncategorized</SelectItem>
                    {sfCategories.map(cat => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsCombinedDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!combinedFundName.trim() || !combinedAccountId || isCreatingCombined}
              onClick={handleCreateCombinedFund}
            >
              {isCreatingCombined ? 'Creating...' : `Create & Link (${unlinkedRows.length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
