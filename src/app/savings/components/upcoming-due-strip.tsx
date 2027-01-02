'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { differenceInCalendarDays, format, startOfDay } from 'date-fns';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Pencil,
  Repeat,
} from 'lucide-react';
import type { SavingsItem, SubscriptionItem } from '@/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { getExchangeRateForItem } from '../hooks/use-savings';
import { getFundingHealth, parseLocalDate } from '../lib/sinking-fund-utils';

interface UpcomingDueStripProps {
  items: SavingsItem[];
  subscriptionsByFundId: Record<string, SubscriptionItem[]>;
  exchangeRate: number | null;
  onEdit: (item: SavingsItem) => void;
}

const formatCad = (amount: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'CAD',
    currencyDisplay: 'narrowSymbol',
  }).format(amount);

export function UpcomingDueStrip({
  items,
  subscriptionsByFundId,
  exchangeRate,
  onEdit,
}: UpcomingDueStripProps) {
  const upcoming = useMemo(() => {
    const today = startOfDay(new Date());
    const entries: {
      key: string;
      item: SavingsItem;
      displayName: string;
      dueDate: string;
      days: number;
      monthsRemainingToSave: number;
      savedCad: number;
      goalCad: number;
      shortCad: number;
      pct: number;
      isOnTrackFuture: boolean;
    }[] = [];

    for (const item of items) {
      if (item.status === 'inactive') continue;
      const rate = getExchangeRateForItem(item, exchangeRate);
      const todayMonthStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
      const fundedThisMonth = item.lastFundedMonth === todayMonthStr;

      if (Array.isArray(item.milestones) && item.milestones.length > 0) {
        const uncompleted = [...item.milestones]
          .filter(m => !m.completed && Boolean(m.dueDate) && (m.amount || 0) > 0)
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

        let priorAmount = 0;
        for (const ms of uncompleted) {
          const dueObj = parseLocalDate(ms.dueDate);
          const days = differenceInCalendarDays(dueObj, today);
          if (days <= 60) {
            const effectiveSavedNative = Math.max(0, (item.amount || 0) - priorAmount);
            const savedCad = Math.min(ms.amount, effectiveSavedNative) * rate;
            const goalCad = ms.amount * rate;
            const shortCad = Math.max(0, goalCad - savedCad);
            const pct = goalCad > 0 ? Math.min(100, (savedCad / goalCad) * 100) : 0;
            const rawMonths =
              (dueObj.getFullYear() - today.getFullYear()) * 12 +
              (dueObj.getMonth() - today.getMonth());
            const monthsRemainingToSave = Math.max(0, rawMonths - (fundedThisMonth ? 1 : 0));
            const health = getFundingHealth({
              amount: effectiveSavedNative,
              totalCost: ms.amount,
              dueDate: ms.dueDate,
              recurrence: item.recurrence,
              activatedAt: item.activatedAt,
              status: item.status,
            });
            const isOnTrackFuture =
              shortCad > 0.01 && monthsRemainingToSave > 0 && health.status === 'on-track';

            entries.push({
              key: `${item.id}:${ms.id}`,
              item,
              displayName: ms.label ? `${item.name} — ${ms.label}` : item.name,
              dueDate: ms.dueDate,
              days,
              monthsRemainingToSave,
              savedCad,
              goalCad,
              shortCad,
              pct,
              isOnTrackFuture,
            });
          }
          priorAmount += ms.amount;
        }
      } else if (item.dueDate && (item.totalCost || 0) > 0) {
        const health = getFundingHealth(item);
        const days = health.daysUntilDue;
        if (days !== null && days <= 60) {
          const dueObj = parseLocalDate(item.dueDate);
          const savedCad = (item.amount || 0) * rate;
          const goalCad = (item.totalCost || 0) * rate;
          const shortCad = Math.max(0, goalCad - savedCad);
          const pct = goalCad > 0 ? Math.min(100, (savedCad / goalCad) * 100) : 0;
          const rawMonths =
            (dueObj.getFullYear() - today.getFullYear()) * 12 +
            (dueObj.getMonth() - today.getMonth());
          const monthsRemainingToSave = Math.max(0, rawMonths - (fundedThisMonth ? 1 : 0));
          const isOnTrackFuture =
            shortCad > 0.01 && monthsRemainingToSave > 0 && health.status === 'on-track';

          entries.push({
            key: item.id,
            item,
            displayName: item.name,
            dueDate: item.dueDate,
            days,
            monthsRemainingToSave,
            savedCad,
            goalCad,
            shortCad,
            pct,
            isOnTrackFuture,
          });
        }
      }
    }

    return entries.sort((a, b) => a.days - b.days);
  }, [items, exchangeRate]);

  const urgentShortfallCad = useMemo(
    () => upcoming.filter(e => !e.isOnTrackFuture).reduce((sum, entry) => sum + entry.shortCad, 0),
    [upcoming]
  );

  if (upcoming.length === 0) {
    return null;
  }

  return (
    <Card className="mb-6">
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <CardTitle className="text-lg flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-primary" />
              Upcoming Due Soon (Next 60 Days)
              <Badge variant="secondary" className="ml-1">
                {upcoming.length}
              </Badge>
            </CardTitle>
            <CardDescription>
              Check whether your upcoming sinking fund expenses are fully funded before they hit.
            </CardDescription>
          </div>
          {urgentShortfallCad > 0.5 ? (
            <Badge variant="outline" className="self-start sm:self-auto border-amber-500/70 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5 mr-1" />
              Short by {formatCad(urgentShortfallCad)} total
            </Badge>
          ) : (
            <Badge variant="secondary" className="self-start sm:self-auto text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
              All upcoming funds on track
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {upcoming.map(({ key, item, displayName, dueDate, days, monthsRemainingToSave, savedCad, goalCad, shortCad, pct, isOnTrackFuture }) => {
            const isFunded = shortCad <= 0.01;
            const isOverdue = days < 0;
            const linkedSubs = subscriptionsByFundId[item.id] || [];

            let dueText = '';
            if (days === 0) dueText = 'Due today';
            else if (days === 1) dueText = 'Tomorrow';
            else if (isOverdue) dueText = `Overdue ${Math.abs(days)}d`;
            else dueText = `In ${days}d`;

            return (
              <div
                key={key}
                className={cn(
                  'rounded-lg border p-3.5 flex flex-col justify-between gap-2.5 bg-card',
                  isFunded && 'border-emerald-500/40 bg-emerald-50/30 dark:bg-emerald-950/15',
                  isOnTrackFuture && 'border-emerald-500/30 bg-card',
                  !isFunded && !isOnTrackFuture && isOverdue && 'border-destructive/50 bg-destructive/5',
                  !isFunded && !isOnTrackFuture && !isOverdue && 'border-amber-500/50 bg-amber-50/30 dark:bg-amber-950/15'
                )}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/sinking-funds/${item.id}`}
                        className="font-semibold text-sm hover:underline truncate block"
                      >
                        {displayName}
                      </Link>
                      <div className="flex items-center gap-1.5 flex-wrap mt-1">
                        <Badge
                          variant={isOverdue && !isFunded ? 'destructive' : 'secondary'}
                          className="text-[10px] px-1.5 py-0"
                        >
                          {dueText}
                        </Badge>
                        {isFunded ? (
                          <Badge variant="secondary" className="text-[10px] px-1.5 py-0 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" />
                            Fully Funded
                          </Badge>
                        ) : isOnTrackFuture ? (
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-emerald-500/50 text-emerald-700 dark:text-emerald-400">
                            On Track · {formatCad(shortCad)} left ({monthsRemainingToSave} {monthsRemainingToSave === 1 ? 'mo' : 'mos'})
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-500/70 text-amber-700 dark:text-amber-400">
                            Short {formatCad(shortCad)}
                          </Badge>
                        )}
                        {linkedSubs.length > 0 && (
                          <Link href="/subscriptions">
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 gap-0.5 hover:bg-accent">
                              <Repeat className="h-2.5 w-2.5" />
                              {linkedSubs.length === 1 ? 'Sub' : `${linkedSubs.length} Subs`}
                            </Badge>
                          </Link>
                        )}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0 no-print"
                      title="Edit Sinking Fund"
                      onClick={() => onEdit(item)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  </div>

                  <div className="space-y-1">
                    <Progress value={pct} className="h-1.5" />
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        {formatCad(savedCad)} / {formatCad(goalCad)}
                      </span>
                      <span>{format(parseLocalDate(dueDate), 'MMM d, yyyy')}</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
