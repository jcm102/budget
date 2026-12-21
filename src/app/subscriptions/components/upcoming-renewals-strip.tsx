'use client';

import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  AlertCircle,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  ExternalLink,
  Pencil,
  PiggyBank,
  RefreshCw,
} from 'lucide-react';
import type { SubscriptionItem, SavingsItem } from '@/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { buildGoogleCalendarUrl } from '@/lib/subscription-calendar';
import {
  formatCad,
  formatCurrency,
  getCostInCad,
  getDaysUntilRenewal,
  getFrequencyShortLabel,
  getSubscriptionCategoryLabel,
  isBillableSubscription,
  isNonMonthlyFrequency,
  parseLocalDate,
} from '../lib/subscription-utils';

interface UpcomingRenewalsStripProps {
  subscriptions: SubscriptionItem[];
  savingsMap: Record<string, SavingsItem>;
  accountMap: Record<string, string>;
  categoryMap: Record<string, string>;
  exchangeRate: number;
  onMarkRenewed: (item: SubscriptionItem) => void;
  onEdit: (item: SubscriptionItem) => void;
}

const WINDOW_OPTIONS = [30, 60, 90] as const;

export function UpcomingRenewalsStrip({
  subscriptions,
  savingsMap,
  accountMap,
  categoryMap,
  exchangeRate,
  onMarkRenewed,
  onEdit,
}: UpcomingRenewalsStripProps) {
  const [windowDays, setWindowDays] = useState<(typeof WINDOW_OPTIONS)[number]>(30);

  const upcoming = useMemo(() => {
    return subscriptions
      .filter(isBillableSubscription)
      .map(sub => ({
        sub,
        days: getDaysUntilRenewal(sub.nextRenewalDate),
        costCad: getCostInCad(sub, exchangeRate),
      }))
      .filter(entry => entry.days !== null && entry.days <= windowDays)
      .sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999));
  }, [subscriptions, windowDays, exchangeRate]);

  const totalCad = useMemo(
    () => upcoming.reduce((sum, item) => sum + item.costCad, 0),
    [upcoming]
  );

  if (subscriptions.length === 0) {
    return null;
  }

  return (
    <Card className="mb-6">
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="text-lg flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-primary" />
              Renewing Soon
              {upcoming.length > 0 && (
                <Badge variant="secondary" className="ml-1">
                  {upcoming.length} · {formatCad(totalCad)}
                </Badge>
              )}
            </CardTitle>
            <CardDescription>
              Catch annual, quarterly, and upcoming charges before they hit your account.
            </CardDescription>
          </div>
          <div className="inline-flex rounded-md border bg-muted/40 p-0.5 self-start sm:self-auto no-print">
            {WINDOW_OPTIONS.map(days => (
              <Button
                key={days}
                type="button"
                size="sm"
                variant={windowDays === days ? 'default' : 'ghost'}
                className="h-7 px-2.5 text-xs"
                onClick={() => setWindowDays(days)}
              >
                {days}d
              </Button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {upcoming.length === 0 ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-3">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            No subscriptions renewing in the next {windowDays} days.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {upcoming.map(({ sub, days, costCad }) => {
              const isOverdue = days !== null && days < 0;
              const isUrgent = days !== null && days >= 0 && days <= 7;
              const isIrregular = isNonMonthlyFrequency(sub.billingFrequency);
              const linkedFund = sub.sinkingFundId ? savingsMap[sub.sinkingFundId] : undefined;
              const categoryLabel = getSubscriptionCategoryLabel(sub, categoryMap);

              let dueLabel = '';
              if (days === 0) dueLabel = 'Due today';
              else if (days === 1) dueLabel = 'Tomorrow';
              else if (isOverdue) dueLabel = `Overdue by ${Math.abs(days!)}d`;
              else dueLabel = `In ${days} days`;

              return (
                <div
                  key={sub.id}
                  className={cn(
                    'flex flex-col justify-between rounded-lg border p-3.5 transition-colors bg-card',
                    isOverdue && 'border-destructive/50 bg-destructive/5',
                    isUrgent && !isOverdue && 'border-amber-500/50 bg-amber-50/40 dark:bg-amber-950/20',
                    isIrregular && !isOverdue && !isUrgent && 'border-primary/30'
                  )}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onEdit(sub)}
                          className="font-semibold text-sm hover:underline text-left truncate block max-w-full"
                        >
                          {sub.serviceName}
                        </button>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <Badge
                            variant={isOverdue ? 'destructive' : isUrgent ? 'default' : 'secondary'}
                            className="text-[11px] px-1.5 py-0"
                          >
                            {isOverdue && <AlertCircle className="h-3 w-3 mr-1" />}
                            {dueLabel}
                          </Badge>
                          <Badge variant="outline" className="text-[11px] px-1.5 py-0">
                            {getFrequencyShortLabel(sub.billingFrequency)}
                          </Badge>
                          {categoryLabel !== 'Uncategorized' && (
                            <Badge variant="secondary" className="text-[11px] px-1.5 py-0">
                              {categoryLabel}
                            </Badge>
                          )}
                          {sub.status === 'trial' && (
                            <Badge variant="secondary" className="text-[11px] px-1.5 py-0 bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-200">
                              Trial
                            </Badge>
                          )}
                          {sub.autoRenew === false && (
                            <Badge variant="outline" className="text-[11px] px-1.5 py-0 text-muted-foreground">
                              Manual
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-semibold text-sm">{formatCad(costCad)}</div>
                        {sub.currency === 'USD' && (
                          <div className="text-[11px] text-muted-foreground">
                            {formatCurrency(sub.cost, 'USD')}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between text-xs text-muted-foreground">
                      <span>{format(parseLocalDate(sub.nextRenewalDate), 'MMM d, yyyy')}</span>
                      <span className="truncate max-w-[140px]">
                        {accountMap[sub.accountId] || 'Unassigned'}
                      </span>
                    </div>

                    {linkedFund && (
                      <div className="mt-1.5 flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                        <PiggyBank className="h-3 w-3 shrink-0" />
                        <span className="truncate">Funded via {linkedFund.name}</span>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 pt-2.5 border-t flex items-center justify-between gap-2 no-print">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs flex-1"
                      onClick={() => onMarkRenewed(sub)}
                    >
                      <RefreshCw className="h-3 w-3 mr-1.5" />
                      Mark Renewed
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs shrink-0"
                      title="Edit Subscription"
                      onClick={() => onEdit(sub)}
                    >
                      <Pencil className="h-3 w-3 mr-1" />
                      Edit
                    </Button>
                    {sub.nextRenewalDate && (
                      <Button asChild type="button" size="icon" variant="ghost" className="h-7 w-7 shrink-0" title="Add to Google Calendar">
                        <a
                          href={buildGoogleCalendarUrl(sub, accountMap, categoryMap, exchangeRate)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <CalendarPlus className="h-3.5 w-3.5" />
                        </a>
                      </Button>
                    )}
                    {sub.manageUrl && (
                      <Button asChild type="button" size="icon" variant="ghost" className="h-7 w-7 shrink-0" title="Open manage/cancel page">
                        <a href={sub.manageUrl} target="_blank" rel="noopener noreferrer">
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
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
  );
}
