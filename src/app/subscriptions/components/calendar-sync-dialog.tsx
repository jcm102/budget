'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CalendarPlus,
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import type { SubscriptionItem } from '@/types';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/hooks/use-toast';
import * as SettingsService from '@/services/settings-service';
import type { CalendarFeedSettings } from '@/services/settings-service';
import { generateSubscriptionsIcs } from '@/lib/subscription-calendar';
import { getRenewalUnits } from '../lib/subscription-utils';

interface CalendarSyncDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subscriptions: SubscriptionItem[];
  accountMap: Record<string, string>;
  categoryMap: Record<string, string>;
  exchangeRate: number;
}

const MONTHLY_REMINDER_OPTIONS = [
  { value: '0', label: 'No reminder' },
  { value: '1', label: '1 day before' },
  { value: '2', label: '2 days before' },
  { value: '3', label: '3 days before' },
  { value: '7', label: '7 days before' },
];

const IRREGULAR_REMINDER_OPTIONS = [
  { value: '0', label: 'No reminder' },
  { value: '1', label: '1 day before' },
  { value: '3', label: '3 days before' },
  { value: '7', label: '7 days before (+ 1 day before)' },
  { value: '14', label: '14 days before (+ 1 day before)' },
  { value: '30', label: '30 days before (+ 1 day before)' },
];

export function CalendarSyncDialog({
  open,
  onOpenChange,
  subscriptions,
  accountMap,
  categoryMap,
  exchangeRate,
}: CalendarSyncDialogProps) {
  const { toast } = useToast();
  const [settings, setSettings] = useState<CalendarFeedSettings | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSavingReminders, setIsSavingReminders] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const load = async () => {
      try {
        setIsLoading(true);
        const data = await SettingsService.getOrCreateCalendarFeedSettings();
        if (active) setSettings(data);
      } catch (error) {
        console.error('Failed to load calendar feed settings:', error);
        toast({
          title: 'Error',
          description: 'Could not load calendar sync settings.',
          variant: 'destructive',
        });
      } finally {
        if (active) setIsLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [open, toast]);

  const activeCount = useMemo(
    () =>
      subscriptions.reduce(
        (count, s) =>
          count + getRenewalUnits(s, exchangeRate, true).filter(u => Boolean(u.nextRenewalDate)).length,
        0
      ),
    [subscriptions, exchangeRate]
  );

  const feedUrl = useMemo(() => {
    if (!settings?.token || !origin) return '';
    return `${origin}/api/subscriptions/calendar?token=${settings.token}`;
  }, [settings?.token, origin]);

  const isLocalhost = useMemo(() => {
    return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?/i.test(origin);
  }, [origin]);

  const handleCopyUrl = async () => {
    if (!feedUrl) return;
    try {
      await navigator.clipboard.writeText(feedUrl);
      setCopied(true);
      toast({
        title: 'Calendar URL copied',
        description: 'Paste this URL in Google Calendar → Other calendars (+) → From URL.',
      });
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast({
        title: 'Copy failed',
        description: 'Please select and copy the URL manually.',
        variant: 'destructive',
      });
    }
  };

  const handleRegenerate = async () => {
    try {
      setIsRegenerating(true);
      const updated = await SettingsService.regenerateCalendarFeedToken();
      setSettings(updated);
      toast({
        title: 'New secret link generated',
        description: 'The previous calendar feed URL has been revoked.',
      });
    } catch (error) {
      console.error('Failed to regenerate token:', error);
      toast({
        title: 'Error',
        description: 'Could not regenerate the calendar link.',
        variant: 'destructive',
      });
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleReminderChange = async (monthly: number, irregular: number) => {
    try {
      setIsSavingReminders(true);
      const updated = await SettingsService.updateCalendarFeedReminders(monthly, irregular);
      setSettings(updated);
      toast({
        title: 'Reminder settings updated',
        description: 'Your live calendar feed and future downloads will use the new reminder timing.',
      });
    } catch (error) {
      console.error('Failed to update reminders:', error);
      toast({
        title: 'Error',
        description: 'Could not save reminder settings.',
        variant: 'destructive',
      });
    } finally {
      setIsSavingReminders(false);
    }
  };

  const handleDownloadIcs = () => {
    const ics = generateSubscriptionsIcs({
      subscriptions,
      accountMap,
      budgetCategoryMap: categoryMap,
      exchangeRate,
      reminderDaysMonthly: settings?.reminderDaysMonthly ?? 1,
      reminderDaysIrregular: settings?.reminderDaysIrregular ?? 7,
    });

    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'tasktrack-subscriptions.ics';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast({
      title: 'Calendar file downloaded',
      description: `Exported ${activeCount} active ${activeCount === 1 ? 'subscription' : 'subscriptions'} to tasktrack-subscriptions.ics.`,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarPlus className="h-5 w-5 text-primary" />
            Sync Subscriptions to Google Calendar
          </DialogTitle>
          <DialogDescription>
            Automatically sync all {activeCount} active &amp; trial subscription renewal dates (with recurring schedules and reminders) to Google Calendar.
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-[70vh] pr-4 -mr-4">
          <div className="space-y-5 pr-1">
            {/* Option 1: Live Subscribable Feed */}
            <div className="rounded-lg border p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-sm">1. Live Subscribable Feed (Auto-Sync)</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Subscribe once in Google Calendar and renewals update automatically when you add, edit, or pause subscriptions.
                  </p>
                </div>
              </div>

              <div className="flex gap-2">
                <Input
                  readOnly
                  value={isLoading ? 'Generating private feed URL...' : feedUrl}
                  className="font-mono text-xs"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button
                  type="button"
                  variant="secondary"
                  className="shrink-0"
                  disabled={!feedUrl || isLoading}
                  onClick={handleCopyUrl}
                >
                  {copied ? <Check className="h-4 w-4 mr-1.5 text-emerald-600" /> : <Copy className="h-4 w-4 mr-1.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>

              {isLocalhost && (
                <div className="flex items-start gap-2 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-300/60 dark:border-amber-800 p-2.5 text-xs text-amber-900 dark:text-amber-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    You&apos;re currently on <strong>localhost</strong>. Google Calendar can only poll a live feed from your deployed public URL. For local testing, use the <strong>Download .ics</strong> button below or the per-subscription <strong>Add to Google Calendar</strong> buttons.
                  </span>
                </div>
              )}

              <ol className="text-xs text-muted-foreground space-y-1 list-decimal list-inside">
                <li>Copy your private feed URL above.</li>
                <li>
                  Open Google Calendar → <strong>Other calendars (+)</strong> → <strong>From URL</strong>.
                </li>
                <li>Paste the URL and click <strong>Add calendar</strong>.</li>
              </ol>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Button asChild type="button" size="sm" variant="outline">
                  <a
                    href="https://calendar.google.com/calendar/u/0/r/settings/addbyurl"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open Google Calendar &ldquo;From URL&rdquo;
                    <ExternalLink className="h-3.5 w-3.5 ml-1.5" />
                  </a>
                </Button>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-xs text-muted-foreground"
                      disabled={isRegenerating || isLoading}
                    >
                      <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                      Regenerate Secret Link
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Regenerate calendar feed URL?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This creates a new private token and immediately stops the old URL from syncing. You will need to re-add the new URL in Google Calendar.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={handleRegenerate}>
                        Regenerate
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>

            {/* Reminder Settings */}
            <div className="rounded-lg border p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-primary" />
                <h3 className="font-semibold text-sm">Reminder Timing</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Quarterly / Annual / Irregular</Label>
                  <Select
                    disabled={isLoading || isSavingReminders}
                    value={String(settings?.reminderDaysIrregular ?? 7)}
                    onValueChange={(val) =>
                      handleReminderChange(settings?.reminderDaysMonthly ?? 1, Number(val))
                    }
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {IRREGULAR_REMINDER_OPTIONS.map(opt => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Monthly / Weekly</Label>
                  <Select
                    disabled={isLoading || isSavingReminders}
                    value={String(settings?.reminderDaysMonthly ?? 1)}
                    onValueChange={(val) =>
                      handleReminderChange(Number(val), settings?.reminderDaysIrregular ?? 7)
                    }
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MONTHLY_REMINDER_OPTIONS.map(opt => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            {/* Option 2: Instant .ics Download */}
            <div className="rounded-lg border p-4 space-y-3">
              <div>
                <h3 className="font-semibold text-sm">2. Instant Download (.ics File)</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Download a snapshot of all {activeCount} active subscriptions to import immediately via Google Calendar → Settings → Import &amp; export (or Apple Calendar / Outlook).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={activeCount === 0}
                  onClick={handleDownloadIcs}
                >
                  <Download className="h-4 w-4 mr-1.5" />
                  Download .ics ({activeCount})
                </Button>
                <Button asChild type="button" size="sm" variant="outline">
                  <a
                    href="https://calendar.google.com/calendar/u/0/r/settings/export"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open Google Calendar Import
                    <ExternalLink className="h-3.5 w-3.5 ml-1.5" />
                  </a>
                </Button>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              Tip: You can also click the <strong>Add to Google Calendar</strong> icon on any individual subscription card or row menu to add a single recurring event directly to your calendar.
            </p>
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
