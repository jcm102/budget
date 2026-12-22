'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { PiggyBank, RefreshCw } from 'lucide-react';
import type { SavingsItem, SubscriptionItem, SubscriptionSubItem } from '@/types';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  advanceRenewalDateString,
  applyTax,
  formatCurrency,
  parseLocalDate,
} from '../lib/subscription-utils';

interface RenewSubscriptionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subscription: SubscriptionItem | null;
  subItem?: SubscriptionSubItem;
  linkedFund: SavingsItem | null;
  isSharedPool: boolean;
  onConfirm: (options: {
    withdrawFromFund: boolean;
    advanceFundDueDate: boolean;
  }) => Promise<void>;
}

export function RenewSubscriptionDialog({
  open,
  onOpenChange,
  subscription,
  subItem,
  linkedFund,
  isSharedPool,
  onConfirm,
}: RenewSubscriptionDialogProps) {
  const [withdrawFromFund, setWithdrawFromFund] = useState(true);
  const [advanceFundDueDate, setAdvanceFundDueDate] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const canAdvanceFundDueDate = Boolean(linkedFund && !isSharedPool && !subItem);

  useEffect(() => {
    if (open) {
      setWithdrawFromFund(Boolean(linkedFund));
      setAdvanceFundDueDate(canAdvanceFundDueDate);
    }
  }, [open, linkedFund, canAdvanceFundDueDate]);

  if (!subscription || !linkedFund) return null;

  const targetName = subItem
    ? `${subscription.serviceName} — ${subItem.name}`
    : subscription.serviceName;
  const currentDate = subItem ? subItem.nextRenewalDate : subscription.nextRenewalDate;
  const frequency = subItem ? subItem.billingFrequency : subscription.billingFrequency;
  const nextDateStr = advanceRenewalDateString(
    currentDate || format(new Date(), 'yyyy-MM-dd'),
    frequency
  );
  const baseCost = subItem ? subItem.cost : subscription.cost;
  const renewalCost = applyTax(baseCost, subscription.taxRate);
  const subCurrency = subscription.currency || 'CAD';

  const handleConfirm = async () => {
    try {
      setIsSubmitting(true);
      await onConfirm({
        withdrawFromFund,
        advanceFundDueDate: canAdvanceFundDueDate && advanceFundDueDate,
      });
      onOpenChange(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <RefreshCw className="h-5 w-5 text-primary" />
            Mark &ldquo;{targetName}&rdquo; Renewed
          </DialogTitle>
          <DialogDescription>
            Next renewal date will advance to{' '}
            <strong>{format(parseLocalDate(nextDateStr), 'MMM d, yyyy')}</strong>.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="rounded-lg border bg-muted/30 p-3.5 space-y-1.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground flex items-center gap-1.5">
                <PiggyBank className="h-4 w-4 text-emerald-600" />
                Linked Sinking Fund
              </span>
              <span className="font-semibold">{linkedFund.name}</span>
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Current fund balance</span>
              <span className="font-medium text-foreground">
                {formatCurrency(linkedFund.amount || 0, linkedFund.currency || 'CAD')}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Renewal cost{subscription.taxRate ? ` (incl. ${subscription.taxRate}% tax)` : ''}</span>
              <span className="font-medium text-foreground">
                {formatCurrency(renewalCost, subCurrency)}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-start space-x-2.5 rounded-md border p-3">
              <Checkbox
                id="renew-withdraw-fund"
                checked={withdrawFromFund}
                onCheckedChange={(checked) => setWithdrawFromFund(Boolean(checked))}
                className="mt-0.5"
              />
              <div className="space-y-0.5">
                <Label htmlFor="renew-withdraw-fund" className="text-sm font-medium cursor-pointer">
                  Withdraw {formatCurrency(renewalCost, subCurrency)} from &ldquo;{linkedFund.name}&rdquo;
                </Label>
                <p className="text-xs text-muted-foreground">
                  Logs the withdrawal on your Sinking Fund and recalculates next month&apos;s EFT transfer.
                </p>
              </div>
            </div>

            {canAdvanceFundDueDate && (
              <div className="flex items-start space-x-2.5 rounded-md border p-3">
                <Checkbox
                  id="renew-advance-fund-date"
                  checked={advanceFundDueDate}
                  onCheckedChange={(checked) => setAdvanceFundDueDate(Boolean(checked))}
                  className="mt-0.5"
                />
                <div className="space-y-0.5">
                  <Label htmlFor="renew-advance-fund-date" className="text-sm font-medium cursor-pointer">
                    Advance Sinking Fund due date to {format(parseLocalDate(nextDateStr), 'MMM d, yyyy')}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Archives this cycle and starts saving evenly for the next renewal.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={isSubmitting} onClick={handleConfirm}>
            {isSubmitting ? 'Updating...' : 'Confirm Renewal'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
