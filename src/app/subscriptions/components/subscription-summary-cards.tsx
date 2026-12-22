'use client';

import { useMemo } from 'react';
import { CalendarClock, PiggyBank, Repeat, TrendingUp, AlertTriangle } from 'lucide-react';
import type { SubscriptionItem, SavingsItem } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  formatCad,
  getAnnualCostCad,
  getDaysUntilRenewal,
  getEffectiveStatus,
  getMonthlyCostCad,
  getNonMonthlyAnnualCostCad,
  getRenewalUnits,
  hasNonMonthlyBilling,
  isBillableSubscription,
} from '../lib/subscription-utils';

interface SubscriptionSummaryCardsProps {
  subscriptions: SubscriptionItem[];
  savingsItems: SavingsItem[];
  exchangeRate: number;
}

export function SubscriptionSummaryCards({
  subscriptions,
  savingsItems,
  exchangeRate,
}: SubscriptionSummaryCardsProps) {
  const stats = useMemo(() => {
    const billable = subscriptions.filter(isBillableSubscription);
    const activeCount = billable.filter(s => getEffectiveStatus(s) === 'active').length;
    const trialCount = billable.filter(s => getEffectiveStatus(s) === 'trial').length;
    const pausedOrCancelledCount = subscriptions.length - billable.length;
    const usdCount = billable.filter(s => s.currency === 'USD').length;

    let monthlyTotalCad = 0;
    let annualTotalCad = 0;
    let nonMonthlyAnnualCad = 0;
    let setAsideMonthlyCad = 0;
    let setAsideCount = 0;
    let linkedSetAsideCount = 0;
    let due30DaysCad = 0;
    let due30DaysCount = 0;
    let overdueCount = 0;

    const savingsIds = new Set(savingsItems.map(s => s.id));

    for (const sub of billable) {
      const mCad = getMonthlyCostCad(sub, exchangeRate);
      const aCad = getAnnualCostCad(sub, exchangeRate);
      monthlyTotalCad += mCad;
      annualTotalCad += aCad;
      nonMonthlyAnnualCad += getNonMonthlyAnnualCostCad(sub, exchangeRate);

      const isIrregular = hasNonMonthlyBilling(sub);
      const needsSetAside = sub.includeInSinkingFund ?? isIrregular;
      if (needsSetAside) {
        setAsideMonthlyCad += mCad;
        setAsideCount++;
        if (sub.sinkingFundId && savingsIds.has(sub.sinkingFundId)) {
          linkedSetAsideCount++;
        }
      }

      const units = getRenewalUnits(sub, exchangeRate, true);
      for (const unit of units) {
        const days = getDaysUntilRenewal(unit.nextRenewalDate);
        if (days !== null) {
          if (days < 0) {
            overdueCount++;
            due30DaysCount++;
            due30DaysCad += unit.costCad;
          } else if (days <= 30) {
            due30DaysCount++;
            due30DaysCad += unit.costCad;
          }
        }
      }
    }

    return {
      activeCount,
      trialCount,
      pausedOrCancelledCount,
      usdCount,
      monthlyTotalCad,
      annualTotalCad,
      nonMonthlyAnnualCad,
      setAsideMonthlyCad,
      setAsideCount,
      linkedSetAsideCount,
      due30DaysCad,
      due30DaysCount,
      overdueCount,
    };
  }, [subscriptions, savingsItems, exchangeRate]);

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            True Monthly Cost
          </CardTitle>
          <Repeat className="h-4 w-4 text-primary" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{formatCad(stats.monthlyTotalCad)}</div>
          <p className="text-xs text-muted-foreground mt-1">
            {stats.activeCount} active
            {stats.trialCount > 0 ? ` · ${stats.trialCount} trial` : ''}
            {stats.pausedOrCancelledCount > 0 ? ` · ${stats.pausedOrCancelledCount} inactive` : ''}
            {stats.usdCount > 0 ? ` · ${stats.usdCount} USD` : ''}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Annualized Total
          </CardTitle>
          <TrendingUp className="h-4 w-4 text-primary" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{formatCad(stats.annualTotalCad)}</div>
          <p className="text-xs text-muted-foreground mt-1">
            {formatCad(stats.nonMonthlyAnnualCad)}/yr from non-monthly plans
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Monthly Set-Aside
          </CardTitle>
          <PiggyBank className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">
            {formatCad(stats.setAsideMonthlyCad)}
            <span className="text-sm font-normal text-muted-foreground">/mo</span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {stats.setAsideCount} irregular {stats.setAsideCount === 1 ? 'biller' : 'billers'} · {stats.linkedSetAsideCount} linked to fund
          </p>
        </CardContent>
      </Card>

      <Card className={stats.overdueCount > 0 ? 'border-amber-500/60 bg-amber-50/40 dark:bg-amber-950/20' : undefined}>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Due Next 30 Days
          </CardTitle>
          {stats.overdueCount > 0 ? (
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          ) : (
            <CalendarClock className="h-4 w-4 text-primary" />
          )}
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{formatCad(stats.due30DaysCad)}</div>
          <p className="text-xs text-muted-foreground mt-1">
            {stats.due30DaysCount} {stats.due30DaysCount === 1 ? 'renewal' : 'renewals'}
            {stats.overdueCount > 0 && (
              <span className="text-amber-700 dark:text-amber-400 font-medium">
                {' '}· {stats.overdueCount} overdue
              </span>
            )}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
