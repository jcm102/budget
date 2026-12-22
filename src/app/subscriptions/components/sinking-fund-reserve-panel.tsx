'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { ArrowUpRight, Link2, Pencil, PiggyBank, CheckCircle2 } from 'lucide-react';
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
import { getExchangeRateForItem } from '@/app/savings/hooks/use-savings';
import {
  applyTax,
  formatCad,
  formatCurrency,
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
  exchangeRate: number;
  onOpenLinkDialog: (item: SubscriptionItem) => void;
  onEdit: (item: SubscriptionItem) => void;
}

export function SinkingFundReservePanel({
  subscriptions,
  savingsMap,
  exchangeRate,
  onOpenLinkDialog,
  onEdit,
}: SinkingFundReservePanelProps) {
  const reserveItems = useMemo(() => {
    return subscriptions
      .filter(isBillableSubscription)
      .filter(sub => sub.includeInSinkingFund ?? hasNonMonthlyBilling(sub))
      .map(sub => {
        const nextDate = getNextRenewalDateForSubscription(sub);
        const renewalCostCad = getCostInCad(sub, exchangeRate);
        const monthlySetAsideCad = getMonthlyCostCad(sub, exchangeRate);
        const monthsLeft = getMonthsUntilRenewal(nextDate);
        const linkedFund = sub.sinkingFundId ? savingsMap[sub.sinkingFundId] : undefined;
        const fundBalanceCad = linkedFund
          ? (linkedFund.amount || 0) * getExchangeRateForItem(linkedFund, exchangeRate)
          : 0;
        const fundTargetCad = linkedFund && linkedFund.totalCost
          ? linkedFund.totalCost * getExchangeRateForItem(linkedFund, exchangeRate)
          : renewalCostCad;
        const progressPct = fundTargetCad > 0 ? Math.min(100, (fundBalanceCad / fundTargetCad) * 100) : 0;

        return {
          sub,
          nextDate,
          renewalCostCad,
          monthlySetAsideCad,
          monthsLeft,
          linkedFund,
          fundBalanceCad,
          fundTargetCad,
          progressPct,
        };
      })
      .sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  }, [subscriptions, savingsMap, exchangeRate]);

  const totals = useMemo(() => {
    const uniqueFunds = new Map<string, number>();
    let totalMonthlySetAside = 0;
    let totalAnnualizedReserve = 0;
    let linkedCount = 0;

    for (const row of reserveItems) {
      totalMonthlySetAside += row.monthlySetAsideCad;
      totalAnnualizedReserve += row.monthlySetAsideCad * 12;
      if (row.linkedFund) {
        linkedCount++;
        uniqueFunds.set(row.linkedFund.id, row.fundBalanceCad);
      }
    }

    const totalSavedAcrossLinked = Array.from(uniqueFunds.values()).reduce((a, b) => a + b, 0);

    return {
      totalMonthlySetAside,
      totalAnnualizedReserve,
      linkedCount,
      unlinkedCount: reserveItems.length - linkedCount,
      totalSavedAcrossLinked,
    };
  }, [reserveItems]);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Recommended Monthly Set-Aside
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCad(totals.totalMonthlySetAside)}/mo</div>
            <p className="text-xs text-muted-foreground mt-1">
              Covers {formatCad(totals.totalAnnualizedReserve)}/yr across {reserveItems.length} {reserveItems.length === 1 ? 'subscription' : 'subscriptions'}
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
                : `${totals.unlinkedCount} not yet linked to a Sinking Fund`}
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

      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle className="text-lg flex items-center gap-2">
                <PiggyBank className="h-5 w-5 text-primary" />
                Irregular &amp; Annual Reserve Planner
              </CardTitle>
              <CardDescription>
                Keep non-monthly subscriptions funded ahead of time. Link each to an existing Sinking Fund or create one in a click.
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="sm" className="self-start sm:self-auto no-print">
              <Link href="/savings">
                Open Sinking Funds
                <ArrowUpRight className="ml-1.5 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {reserveItems.length === 0 ? (
            <div className="text-center py-8 text-sm text-muted-foreground">
              No quarterly, annual, or reserve-tracked subscriptions yet. Toggle &ldquo;Track in Monthly Set-Aside Planner&rdquo; on any subscription to include it here.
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
                    <TableHead className="min-w-[200px]">Sinking Fund</TableHead>
                    <TableHead className="text-right no-print">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reserveItems.map(({
                    sub,
                    nextDate,
                    renewalCostCad,
                    monthlySetAsideCad,
                    monthsLeft,
                    linkedFund,
                    fundBalanceCad,
                    fundTargetCad,
                    progressPct,
                  }) => (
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
                      <TableCell className="text-right font-semibold">
                        {formatCad(monthlySetAsideCad)}/mo
                      </TableCell>
                      <TableCell>
                        {linkedFund ? (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <Link
                                href={`/sinking-funds/${linkedFund.id}`}
                                className="font-medium text-primary hover:underline truncate max-w-[140px]"
                              >
                                {linkedFund.name}
                              </Link>
                              <span className="text-muted-foreground ml-2 shrink-0">
                                {progressPct >= 100 ? (
                                  <span className="inline-flex items-center text-emerald-600 dark:text-emerald-400 font-medium">
                                    <CheckCircle2 className="h-3 w-3 mr-0.5" /> Funded
                                  </span>
                                ) : (
                                  `${formatCad(fundBalanceCad)} / ${formatCad(fundTargetCad)}`
                                )}
                              </span>
                            </div>
                            <Progress value={progressPct} className="h-1.5" />
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">Not linked</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right no-print">
                        <div className="flex items-center justify-end gap-1">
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
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={4} className="text-right font-semibold">
                      Total Monthly Set-Aside Needed
                    </TableCell>
                    <TableCell className="text-right font-bold">
                      {formatCad(totals.totalMonthlySetAside)}/mo
                    </TableCell>
                    <TableCell colSpan={2} />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
