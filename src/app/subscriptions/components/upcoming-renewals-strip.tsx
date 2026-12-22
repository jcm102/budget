'use client';

import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  AlertCircle,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  ExternalLink,
  Layers,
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
  getDaysUntilRenewal,
  getFrequencyShortLabel,
  getRenewalUnits,
  getSubscriptionCategoryLabel,
  hasNonMonthlyBilling,
  hasSubItems,
  isBillableSubscription,
  parseLocalDate,
  type EffectiveRenewalUnit,
} from '../lib/subscription-utils';

interface UpcomingRenewalsStripProps {
  subscriptions: SubscriptionItem[];
  savingsMap: Record<string, SavingsItem>;
  accountMap: Record<string, string>;
  categoryMap: Record<string, string>;
  exchangeRate: number;
  onMarkRenewed: (item: SubscriptionItem, subItemId?: string) => void;
  onEdit: (item: SubscriptionItem) => void;
}

const WINDOW_OPTIONS = [30, 60, 90] as const;

interface GroupedUpcomingCard {
  sub: SubscriptionItem;
  isMulti: boolean;
  dueUnits: (EffectiveRenewalUnit & { days: number })[];
  laterUnits: (EffectiveRenewalUnit & { days: number | null })[];
  soonestDays: number;
  dueTotalCad: number;
  dueTotalNative: number;
}

function getDueBadgeLabel(days: number): string {
  if (days === 0) return 'Due today';
  if (days === 1) return 'Tomorrow';
  if (days < 0) return `Overdue ${Math.abs(days)}d`;
  return `In ${days}d`;
}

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

  const groupedCards = useMemo<GroupedUpcomingCard[]>(() => {
    const cards: GroupedUpcomingCard[] = [];

    for (const sub of subscriptions) {
      if (!isBillableSubscription(sub)) continue;
      const units = getRenewalUnits(sub, exchangeRate, true);
      const isMulti = hasSubItems(sub);

      const withDays = units
        .map(u => ({ ...u, days: getDaysUntilRenewal(u.nextRenewalDate) }))
        .sort((a, b) => (a.days ?? 99999) - (b.days ?? 99999));

      const dueUnits = withDays.filter(
        (u): u is EffectiveRenewalUnit & { days: number } =>
          u.days !== null && u.days <= windowDays
      );

      if (dueUnits.length === 0) continue;

      const laterUnits = withDays.filter(u => u.days === null || u.days > windowDays);
      const dueTotalCad = dueUnits.reduce((sum, u) => sum + u.costCad, 0);
      const dueTotalNative = dueUnits.reduce((sum, u) => sum + u.cost, 0);

      cards.push({
        sub,
        isMulti,
        dueUnits,
        laterUnits,
        soonestDays: dueUnits[0].days,
        dueTotalCad,
        dueTotalNative,
      });
    }

    return cards.sort((a, b) => a.soonestDays - b.soonestDays);
  }, [subscriptions, windowDays, exchangeRate]);

  const { totalCad, totalRenewalsCount } = useMemo(() => {
    let total = 0;
    let count = 0;
    for (const card of groupedCards) {
      total += card.dueTotalCad;
      count += card.dueUnits.length;
    }
    return { totalCad: total, totalRenewalsCount: count };
  }, [groupedCards]);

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
              {totalRenewalsCount > 0 && (
                <Badge variant="secondary" className="ml-1">
                  {totalRenewalsCount} {totalRenewalsCount === 1 ? 'renewal' : 'renewals'} · {formatCad(totalCad)}
                </Badge>
              )}
            </CardTitle>
            <CardDescription>
              Catch annual, quarterly, and upcoming charges before they hit your account. Multi-item billers show all their renewals together on one card.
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
        {groupedCards.length === 0 ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-3">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            No subscriptions renewing in the next {windowDays} days.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {groupedCards.map(card => {
              const { sub, isMulti, dueUnits, laterUnits, soonestDays, dueTotalCad, dueTotalNative } = card;
              const isOverdue = soonestDays < 0;
              const isUrgent = soonestDays >= 0 && soonestDays <= 7;
              const isIrregular = hasNonMonthlyBilling(sub);
              const linkedFund = sub.sinkingFundId ? savingsMap[sub.sinkingFundId] : undefined;
              const categoryLabel = getSubscriptionCategoryLabel(sub, categoryMap);

              if (!isMulti) {
                const unit = dueUnits[0];
                const dueLabel = getDueBadgeLabel(unit.days);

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
                          <div className="font-semibold text-sm">{formatCad(unit.costCad)}</div>
                          {sub.currency === 'USD' && (
                            <div className="text-[11px] text-muted-foreground">
                              {formatCurrency(unit.cost, 'USD')}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between text-xs text-muted-foreground">
                        <span>{format(parseLocalDate(unit.nextRenewalDate), 'MMM d, yyyy')}</span>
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
              }

              // Multi-item biller card (e.g. ClouDNS with multiple domains/sites)
              const totalActiveItems = dueUnits.length + laterUnits.length;

              return (
                <div
                  key={sub.id}
                  className={cn(
                    'flex flex-col justify-between rounded-lg border p-3.5 transition-colors bg-card',
                    isOverdue && 'border-destructive/50 bg-destructive/5',
                    isUrgent && !isOverdue && 'border-amber-500/50 bg-amber-50/40 dark:bg-amber-950/20',
                    !isOverdue && !isUrgent && 'border-primary/40'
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
                          <Badge variant="default" className="text-[11px] px-1.5 py-0">
                            <Layers className="h-3 w-3 mr-1" />
                            {dueUnits.length} due · {totalActiveItems} total
                          </Badge>
                          {categoryLabel !== 'Uncategorized' && (
                            <Badge variant="secondary" className="text-[11px] px-1.5 py-0">
                              {categoryLabel}
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-semibold text-sm">{formatCad(dueTotalCad)}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {sub.currency === 'USD'
                            ? `${formatCurrency(dueTotalNative, 'USD')} due`
                            : `due in ${windowDays}d`}
                        </div>
                      </div>
                    </div>

                    <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                      <span>{accountMap[sub.accountId] || 'Unassigned'}</span>
                      {linkedFund && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                          <PiggyBank className="h-3 w-3" />
                          {linkedFund.name}
                        </span>
                      )}
                    </div>

                    {/* Due soon items */}
                    <div className="mt-2.5 pt-2 border-t space-y-1.5">
                      {dueUnits.map(unit => {
                        const unitOverdue = unit.days < 0;
                        const unitUrgent = unit.days >= 0 && unit.days <= 7;
                        return (
                          <div
                            key={unit.unitId}
                            className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-1.5 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-medium truncate">
                                {unit.subItem?.name || sub.serviceName}
                              </div>
                              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                                <span>{format(parseLocalDate(unit.nextRenewalDate), 'MMM d')}</span>
                                <Badge
                                  variant={unitOverdue ? 'destructive' : unitUrgent ? 'default' : 'secondary'}
                                  className="text-[10px] px-1 py-0 h-4"
                                >
                                  {getDueBadgeLabel(unit.days)}
                                </Badge>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <span className="font-semibold mr-0.5">{formatCad(unit.costCad)}</span>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-6 w-6 no-print"
                                title={`Mark "${unit.subItem?.name}" as renewed`}
                                onClick={() => onMarkRenewed(sub, unit.subItem?.id)}
                              >
                                <RefreshCw className="h-3 w-3" />
                              </Button>
                              <Button
                                asChild
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-6 w-6 no-print"
                                title="Add item to Google Calendar"
                              >
                                <a
                                  href={buildGoogleCalendarUrl(sub, accountMap, categoryMap, exchangeRate, unit.subItem)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <CalendarPlus className="h-3 w-3" />
                                </a>
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Later items under the same biller */}
                    {laterUnits.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-dashed space-y-1">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          Other renewals under {sub.serviceName}:
                        </div>
                        {laterUnits.map(unit => (
                          <div
                            key={unit.unitId}
                            className="flex items-center justify-between gap-2 text-xs text-muted-foreground px-1"
                          >
                            <span className="truncate">{unit.subItem?.name}</span>
                            <span className="shrink-0 whitespace-nowrap">
                              {format(parseLocalDate(unit.nextRenewalDate), 'MMM d, yyyy')} · {formatCad(unit.costCad)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-3 pt-2.5 border-t flex items-center justify-between gap-2 no-print">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs flex-1"
                      onClick={() => onEdit(sub)}
                    >
                      <Pencil className="h-3 w-3 mr-1.5" />
                      Edit {sub.serviceName} Items
                    </Button>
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
