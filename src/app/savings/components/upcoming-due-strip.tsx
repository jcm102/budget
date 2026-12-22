'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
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
    return items
      .filter(item => item.status !== 'inactive' && Boolean(item.dueDate) && (item.totalCost || 0) > 0)
      .map(item => {
        const health = getFundingHealth(item);
        const rate = getExchangeRateForItem(item, exchangeRate);
        const savedCad = (item.amount || 0) * rate;
        const goalCad = (item.totalCost || 0) * rate;
        const shortCad = Math.max(0, goalCad - savedCad);
        const pct = goalCad > 0 ? Math.min(100, (savedCad / goalCad) * 100) : 0;
        return {
          item,
          health,
          days: health.daysUntilDue,
          savedCad,
          goalCad,
          shortCad,
          pct,
        };
      })
      .filter(entry => entry.days !== null && entry.days <= 60)
      .sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999));
  }, [items, exchangeRate]);

  const totalShortfallCad = useMemo(
    () => upcoming.reduce((sum, entry) => sum + entry.shortCad, 0),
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
          {totalShortfallCad > 0.5 ? (
            <Badge variant="outline" className="self-start sm:self-auto border-amber-500/70 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5 mr-1" />
              Short by {formatCad(totalShortfallCad)} total
            </Badge>
          ) : (
            <Badge variant="secondary" className="self-start sm:self-auto text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
              All upcoming funds ready
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {upcoming.map(({ item, days, savedCad, goalCad, shortCad, pct }) => {
            const isFunded = shortCad <= 0.01;
            const isOverdue = days !== null && days < 0;
            const linkedSubs = subscriptionsByFundId[item.id] || [];

            let dueText = '';
            if (days === 0) dueText = 'Due today';
            else if (days === 1) dueText = 'Tomorrow';
            else if (isOverdue) dueText = `Overdue ${Math.abs(days!)}d`;
            else dueText = `In ${days}d`;

            return (
              <div
                key={item.id}
                className={cn(
                  'rounded-lg border p-3.5 flex flex-col justify-between gap-2.5 bg-card',
                  isFunded && 'border-emerald-500/40 bg-emerald-50/30 dark:bg-emerald-950/15',
                  !isFunded && isOverdue && 'border-destructive/50 bg-destructive/5',
                  !isFunded && !isOverdue && 'border-amber-500/50 bg-amber-50/30 dark:bg-amber-950/15'
                )}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/sinking-funds/${item.id}`}
                        className="font-semibold text-sm hover:underline truncate block"
                      >
                        {item.name}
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
                      <span>{format(parseLocalDate(item.dueDate), 'MMM d, yyyy')}</span>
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
