'use client';

import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Calendar, CalendarPlus, Pencil, RefreshCw, Sparkles } from 'lucide-react';
import type { SubscriptionItem } from '@/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { cn } from '@/lib/utils';
import { buildGoogleCalendarUrl } from '@/lib/subscription-calendar';
import {
  buildTwelveMonthProjection,
  formatCad,
  formatCurrency,
  getFrequencyShortLabel,
  getSubscriptionCategoryLabel,
  isNonMonthlyFrequency,
  parseLocalDate,
} from '../lib/subscription-utils';

interface RenewalCalendarProps {
  subscriptions: SubscriptionItem[];
  accountMap: Record<string, string>;
  categoryMap: Record<string, string>;
  exchangeRate: number;
  onMarkRenewed: (item: SubscriptionItem, subItemId?: string) => void;
  onEdit: (item: SubscriptionItem) => void;
}

const chartConfig = {
  monthlyTotalCad: {
    label: 'Monthly / Frequent',
    color: 'hsl(var(--chart-2))',
  },
  irregularTotalCad: {
    label: 'Quarterly / Annual / Irregular',
    color: 'hsl(var(--chart-1))',
  },
} satisfies ChartConfig;

export function RenewalCalendar({
  subscriptions,
  accountMap,
  categoryMap,
  exchangeRate,
  onMarkRenewed,
  onEdit,
}: RenewalCalendarProps) {
  const buckets = useMemo(
    () => buildTwelveMonthProjection(subscriptions, exchangeRate),
    [subscriptions, exchangeRate]
  );

  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() => buckets[0]?.monthKey || '');

  const activeBucket = useMemo(
    () => buckets.find(b => b.monthKey === selectedMonthKey) || buckets[0],
    [buckets, selectedMonthKey]
  );

  const averageMonthlyCad = useMemo(() => {
    if (buckets.length === 0) return 0;
    const total = buckets.reduce((sum, b) => sum + b.totalCad, 0);
    return total / buckets.length;
  }, [buckets]);

  const peakBucket = useMemo(() => {
    return buckets.reduce((max, b) => (b.totalCad > (max?.totalCad || 0) ? b : max), buckets[0]);
  }, [buckets]);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle className="text-lg">12-Month Subscription Cashflow</CardTitle>
              <CardDescription>
                Spot high-spend renewal months where quarterly and annual bills stack up.
              </CardDescription>
            </div>
            {peakBucket && peakBucket.totalCad > 0 && (
              <div className="flex items-center gap-2 text-xs bg-secondary/60 px-3 py-1.5 rounded-md">
                <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                <span>
                  Peak month: <strong>{peakBucket.fullLabel}</strong> ({formatCad(peakBucket.totalCad)})
                </span>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <ChartContainer config={chartConfig} className="h-[260px] w-full">
            <BarChart
              data={buckets}
              margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              onClick={(state) => {
                if (state && state.activePayload && state.activePayload[0]?.payload?.monthKey) {
                  setSelectedMonthKey(state.activePayload[0].payload.monthKey);
                }
              }}
            >
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis
                dataKey="monthLabel"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tickFormatter={(val) => `$${val}`}
                width={56}
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    formatter={(value, name) => (
                      <div className="flex items-center justify-between gap-4 w-full">
                        <span className="text-muted-foreground">
                          {name === 'monthlyTotalCad' ? 'Monthly / Frequent' : 'Quarterly / Annual'}
                        </span>
                        <span className="font-mono font-semibold">{formatCad(Number(value))}</span>
                      </div>
                    )}
                  />
                }
              />
              <Bar
                dataKey="monthlyTotalCad"
                stackId="a"
                fill="var(--color-monthlyTotalCad)"
                radius={[0, 0, 4, 4]}
                className="cursor-pointer"
              />
              <Bar
                dataKey="irregularTotalCad"
                stackId="a"
                fill="var(--color-irregularTotalCad)"
                radius={[4, 4, 0, 0]}
                className="cursor-pointer"
              />
            </BarChart>
          </ChartContainer>
          <div className="flex flex-wrap items-center justify-between gap-2 mt-3 text-xs text-muted-foreground">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: 'hsl(var(--chart-2))' }} />
                Monthly / Frequent
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: 'hsl(var(--chart-1))' }} />
                Quarterly / Annual / Irregular
              </span>
            </div>
            <span>12-month avg: <strong>{formatCad(averageMonthlyCad)}/mo</strong></span>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
        {buckets.map(bucket => {
          const isSelected = activeBucket?.monthKey === bucket.monthKey;
          const hasIrregular = bucket.irregularTotalCad > 0;
          const isSpike = averageMonthlyCad > 0 && bucket.totalCad > averageMonthlyCad * 1.35;

          return (
            <button
              key={bucket.monthKey}
              type="button"
              onClick={() => setSelectedMonthKey(bucket.monthKey)}
              className={cn(
                'text-left rounded-lg border p-3 transition-all hover:border-primary/60',
                isSelected ? 'border-primary ring-2 ring-primary/20 bg-primary/5' : 'bg-card'
              )}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold text-sm">{bucket.fullLabel}</span>
                {isSpike && (
                  <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                    Spike
                  </Badge>
                )}
              </div>
              <div className="text-lg font-bold mt-1">{formatCad(bucket.totalCad)}</div>
              <div className="flex items-center justify-between text-xs text-muted-foreground mt-1">
                <span>
                  {bucket.occurrences.length} {bucket.occurrences.length === 1 ? 'charge' : 'charges'}
                </span>
                {hasIrregular && (
                  <span className="text-amber-700 dark:text-amber-400 font-medium">
                    +{formatCad(bucket.irregularTotalCad)} irreg.
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {activeBucket && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-primary" />
                  {activeBucket.fullLabel} Renewals
                </CardTitle>
                <CardDescription>
                  {activeBucket.occurrences.length} scheduled {activeBucket.occurrences.length === 1 ? 'charge' : 'charges'} totaling {formatCad(activeBucket.totalCad)}
                </CardDescription>
              </div>
              {activeBucket.irregularTotalCad > 0 && (
                <Badge variant="secondary">
                  Non-monthly: {formatCad(activeBucket.irregularTotalCad)}
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {activeBucket.occurrences.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">
                No subscriptions scheduled to renew in {activeBucket.fullLabel}.
              </p>
            ) : (
              <div className="divide-y">
                {activeBucket.occurrences.map((occ, idx) => {
                  const isIrregular = isNonMonthlyFrequency(occ.billingFrequency);
                  const targetNextDate = occ.subItem
                    ? occ.subItem.nextRenewalDate
                    : occ.subscription.nextRenewalDate;
                  const isAutoRenew = occ.subItem
                    ? (occ.subItem.autoRenew ?? occ.subscription.autoRenew ?? true)
                    : (occ.subscription.autoRenew ?? true);

                  return (
                    <div
                      key={`${occ.subscription.id}-${occ.subItem?.id || 'main'}-${occ.date}-${idx}`}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-16 text-xs font-mono text-muted-foreground shrink-0">
                          {format(parseLocalDate(occ.date), 'MMM d')}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => onEdit(occ.subscription)}
                              className="font-medium text-sm hover:underline text-left"
                            >
                              {occ.subscription.serviceName}
                              {occ.subItem && (
                                <span className="text-muted-foreground font-normal">
                                  {' '}— {occ.subItem.name}
                                </span>
                              )}
                            </button>
                            <Badge variant={isIrregular ? 'default' : 'secondary'} className="text-[11px]">
                              {getFrequencyShortLabel(occ.billingFrequency)}
                            </Badge>
                            {!isAutoRenew && (
                              <Badge variant="outline" className="text-[11px]">Manual</Badge>
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {accountMap[occ.subscription.accountId] || 'Unassigned account'}
                            {getSubscriptionCategoryLabel(occ.subscription, categoryMap) !== 'Uncategorized' && (
                              <> · {getSubscriptionCategoryLabel(occ.subscription, categoryMap)}</>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-2 pl-16 sm:pl-0">
                        <div className="text-right mr-1">
                          <div className="font-semibold text-sm">{formatCad(occ.amountCad)}</div>
                          {occ.currency === 'USD' && (
                            <div className="text-[11px] text-muted-foreground">
                              {formatCurrency(occ.nativeAmount, 'USD')}
                            </div>
                          )}
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs no-print"
                          title="Edit Subscription"
                          onClick={() => onEdit(occ.subscription)}
                        >
                          <Pencil className="h-3 w-3 mr-1" />
                          Edit
                        </Button>
                        <Button
                          asChild
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 no-print"
                          title="Add to Google Calendar"
                        >
                          <a
                            href={buildGoogleCalendarUrl(occ.subscription, accountMap, categoryMap, exchangeRate, occ.subItem)}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <CalendarPlus className="h-3.5 w-3.5" />
                          </a>
                        </Button>
                        {occ.date === targetNextDate && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs no-print"
                            onClick={() => onMarkRenewed(occ.subscription, occ.subItem?.id)}
                          >
                            <RefreshCw className="h-3 w-3 mr-1" />
                            Renewed
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
