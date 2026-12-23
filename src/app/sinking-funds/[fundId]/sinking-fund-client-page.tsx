'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  RefreshCw,
  Repeat,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { SinkingFundTransaction, SavingsItem, SubscriptionItem } from '@/types';
import * as SavingsService from '@/services/savings-service';
import * as SubscriptionService from '@/services/subscription-service';
import { useUser } from '@/firebase';
import { calculateMonthlyAmount } from '@/app/savings/hooks/use-savings';
import { getFundingHealth, parseLocalDate } from '@/app/savings/lib/sinking-fund-utils';
import {
  applyTax,
  formatCurrency as formatSubCurrency,
  getFrequencyShortLabel,
  getNextRenewalDateForSubscription,
} from '@/app/subscriptions/lib/subscription-utils';

const formatSafeDate = (dateString: string) => {
  if (!dateString) return '-';
  if (dateString.includes('T')) {
    return format(new Date(dateString), 'MMM d, yyyy');
  }
  return format(parseLocalDate(dateString), 'MMM d, yyyy');
};

const formatCurrency = (amount: number, currency: 'CAD' | 'USD' = 'CAD') => {
  const formatted = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
  }).format(amount);
  return currency === 'USD' ? `${formatted} USD` : formatted;
};

type SinkingFundClientPageProps = {
  fundId: string;
  initialTransactions: SinkingFundTransaction[];
};

export function SinkingFundClientPage({ fundId, initialTransactions }: SinkingFundClientPageProps) {
  const [transactions, setTransactions] = useState<SinkingFundTransaction[]>(initialTransactions);
  const [fundDetails, setFundDetails] = useState<SavingsItem | null>(null);
  const [linkedSubscriptions, setLinkedSubscriptions] = useState<SubscriptionItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { user } = useUser();

  const fetchFundDetails = useCallback(async () => {
    const [fund, allSubs] = await Promise.all([
      SavingsService.getSavingsItemById(fundId),
      SubscriptionService.getSubscriptions('all'),
    ]);
    if (fund) {
      fund.monthlyAmount = calculateMonthlyAmount(fund);
    }
    setFundDetails(fund);
    setLinkedSubscriptions(allSubs.filter(s => s.sinkingFundId === fundId));
    setIsLoading(false);
  }, [fundId]);

  const fetchTransactions = async () => {
    const fetchedTransactions = await SavingsService.getSinkingFundTransactions(fundId);
    setTransactions(fetchedTransactions);
  };

  useEffect(() => {
    if (user) {
      fetchFundDetails();
    }
  }, [user, fetchFundDetails]);

  const health = fundDetails ? getFundingHealth(fundDetails) : null;
  const progress =
    fundDetails && fundDetails.totalCost && fundDetails.totalCost > 0
      ? Math.min(100, ((fundDetails.amount || 0) / fundDetails.totalCost) * 100)
      : 0;

  return (
    <div className="container mx-auto max-w-4xl p-4 md:p-8">
      <header className="mb-8 flex items-center justify-between">
        <Button asChild variant="outline">
          <Link href="/savings">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Sinking Funds
          </Link>
        </Button>
        {linkedSubscriptions.length > 0 && (
          <Button asChild variant="outline" size="sm">
            <Link href="/subscriptions">
              <Repeat className="mr-1.5 h-4 w-4" />
              View Subscriptions
            </Link>
          </Button>
        )}
      </header>

      <main className="space-y-6">
        {isLoading ? (
          <>
            <Skeleton className="h-10 w-3/4 mb-4" />
            <Skeleton className="h-24 w-full mb-6" />
          </>
        ) : fundDetails ? (
          <>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-3xl font-bold font-headline text-primary">{fundDetails.name}</h1>
                {fundDetails.currency === 'USD' && <Badge variant="outline">USD</Badge>}
                {health?.status === 'funded' && (
                  <Badge variant="secondary" className="text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Funded
                  </Badge>
                )}
                {health?.status === 'on-track' && fundDetails.dueDate && (
                  <Badge variant="outline" className="text-emerald-700 dark:text-emerald-400 border-emerald-500/40">
                    On Track
                  </Badge>
                )}
                {(health?.status === 'behind' || health?.status === 'overdue') && (
                  <Badge variant="outline" className="border-amber-500/70 text-amber-700 dark:text-amber-400">
                    {health.status === 'overdue' ? 'Overdue' : 'Behind'} by{' '}
                    {formatCurrency(health.shortfall, fundDetails.currency)}
                  </Badge>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-3 mt-4">
                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs font-medium text-muted-foreground">Saved Balance</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">
                      {formatCurrency(fundDetails.amount || 0, fundDetails.currency)}
                    </div>
                    {fundDetails.totalCost ? (
                      <div className="mt-2 space-y-1">
                        <Progress value={progress} className="h-1.5" />
                        <p className="text-xs text-muted-foreground">
                          {Math.round(progress)}% of {formatCurrency(fundDetails.totalCost, fundDetails.currency)}
                        </p>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs font-medium text-muted-foreground">Monthly Contribution</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-primary">
                      {formatCurrency(fundDetails.monthlyAmount || 0, fundDetails.currency)}
                      <span className="text-sm font-normal text-muted-foreground">/mo</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {fundDetails.isCustomGoal ? 'Custom monthly goal' : 'Auto-paced to due date'}
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs font-medium text-muted-foreground">Due Date</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">
                      {fundDetails.dueDate ? formatSafeDate(fundDetails.dueDate) : 'Ongoing'}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {fundDetails.recurrence && fundDetails.recurrence !== 'None'
                        ? fundDetails.recurrence
                        : 'One-time / flexible'}
                    </p>
                  </CardContent>
                </Card>
              </div>
            </div>

            {Array.isArray(fundDetails.milestones) && fundDetails.milestones.length > 0 && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base flex items-center gap-2">
                    <CalendarDays className="h-4 w-4 text-primary" />
                    Scheduled Target Dates ({fundDetails.milestones.length})
                  </CardTitle>
                  <CardDescription>
                    Multiple payout targets tracked under this sinking fund.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="divide-y">
                    {[...fundDetails.milestones]
                      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
                      .map(ms => {
                        const isNext = !ms.completed && ms.dueDate === fundDetails.dueDate;
                        return (
                          <div key={ms.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={ms.completed ? 'line-through text-muted-foreground' : 'font-medium'}>
                                {ms.label || formatSafeDate(ms.dueDate)}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {formatSafeDate(ms.dueDate)}
                              </span>
                              {ms.completed ? (
                                <Badge variant="secondary" className="text-[10px]">Completed</Badge>
                              ) : isNext ? (
                                <Badge variant="default" className="text-[10px]">Active Target</Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px]">Upcoming</Badge>
                              )}
                            </div>
                            <div className="font-semibold">
                              {formatCurrency(ms.amount, fundDetails.currency)}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </CardContent>
              </Card>
            )}

            {linkedSubscriptions.length > 0 && (
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-base flex items-center gap-2">
                        <Repeat className="h-4 w-4 text-primary" />
                        Linked Subscriptions ({linkedSubscriptions.length})
                      </CardTitle>
                      <CardDescription>
                        Subscriptions funded through this Sinking Fund.
                      </CardDescription>
                    </div>
                    <Button asChild variant="ghost" size="sm">
                      <Link href="/subscriptions">
                        Manage
                        <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="divide-y">
                    {linkedSubscriptions.map(sub => {
                      const nextDate = getNextRenewalDateForSubscription(sub);
                      return (
                        <div key={sub.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                          <div>
                            <div className="font-medium">{sub.serviceName}</div>
                            <div className="text-xs text-muted-foreground">
                              {getFrequencyShortLabel(sub.billingFrequency)} · Next renewal:{' '}
                              {nextDate ? formatSafeDate(nextDate) : '-'}
                            </div>
                          </div>
                          <div className="text-right font-semibold">
                            {formatSubCurrency(applyTax(sub.cost, sub.taxRate), sub.currency || 'CAD')}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}
          </>
        ) : null}

        <Card>
          <CardHeader>
            <div className="flex justify-between items-center">
              <CardTitle>Transaction History</CardTitle>
              <Button variant="outline" size="icon" onClick={fetchTransactions} className="h-8 w-8">
                <RefreshCw className="h-4 w-4" />
                <span className="sr-only">Refresh Transactions</span>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transactions.length > 0 ? (
                  transactions.map(tx => (
                    <TableRow key={tx.id}>
                      <TableCell className="whitespace-nowrap">{formatSafeDate(tx.date)}</TableCell>
                      <TableCell className="capitalize">{tx.type}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{tx.notes || '-'}</TableCell>
                      <TableCell
                        className={`text-right whitespace-nowrap font-medium ${
                          tx.type === 'deposit'
                            ? 'text-green-600'
                            : tx.type === 'withdraw'
                              ? 'text-destructive'
                              : ''
                        }`}
                      >
                        {tx.type === 'deposit' ? '+' : tx.type === 'withdraw' ? '-' : ''}{' '}
                        {formatCurrency(tx.amount, fundDetails?.currency || 'CAD')}
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                      No transactions found for this fund.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
