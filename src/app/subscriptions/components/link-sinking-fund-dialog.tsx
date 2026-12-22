'use client';

import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Link2, PiggyBank, PlusCircle, Unlink } from 'lucide-react';
import type { SavingsItem, SubscriptionItem } from '@/types';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAccountDetails } from '@/hooks/use-account-details';
import { useSinkingFundCategories } from '@/hooks/use-sinking-fund-categories';
import { useToast } from '@/hooks/use-toast';
import * as SavingsService from '@/services/savings-service';
import {
  applyTax,
  formatCurrency,
  getMonthlyCostFromAmount,
  hasSubItems,
  isBillableSubscription,
  mapFrequencyToSavingsRecurrence,
} from '../lib/subscription-utils';

interface LinkSinkingFundDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subscription: SubscriptionItem | null;
  savingsItems: SavingsItem[];
  onLink: (subscriptionId: string, sinkingFundId: string | null) => Promise<void>;
  onSinkingFundsChanged: () => Promise<void>;
}

export function LinkSinkingFundDialog({
  open,
  onOpenChange,
  subscription,
  savingsItems,
  onLink,
  onSinkingFundsChanged,
}: LinkSinkingFundDialogProps) {
  const { accounts } = useAccountDetails();
  const { categories } = useSinkingFundCategories();
  const { toast } = useToast();

  const savingsAccounts = useMemo(
    () => accounts.filter(a => a.type === 'Savings'),
    [accounts]
  );

  const defaultSavingsAccountId = useMemo(() => {
    const eq = savingsAccounts.find(a => a.name.toLowerCase().includes('sinking'));
    return eq?.id || savingsAccounts[0]?.id || accounts[0]?.id || '';
  }, [savingsAccounts, accounts]);

  const [mode, setMode] = useState<'existing' | 'create'>('existing');
  const [selectedFundId, setSelectedFundId] = useState<string>('');
  const [newFundName, setNewFundName] = useState('');
  const [newFundAccountId, setNewFundAccountId] = useState('');
  const [newFundCategoryId, setNewFundCategoryId] = useState<string>('none');
  const [newFundInitialAmount, setNewFundInitialAmount] = useState<string>('0');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (open && subscription) {
      setSelectedFundId(subscription.sinkingFundId || '');
      setNewFundName(subscription.serviceName);
      setNewFundAccountId(defaultSavingsAccountId);
      setNewFundCategoryId('none');
      setNewFundInitialAmount('0');
      setMode(savingsItems.length > 0 ? 'existing' : 'create');
    }
  }, [open, subscription, defaultSavingsAccountId, savingsItems.length]);

  if (!subscription) return null;

  const isMultiItem = hasSubItems(subscription);
  const multiMonthlyNative = isMultiItem
    ? subscription.subItems!
        .filter(isBillableSubscription)
        .reduce(
          (sum, si) =>
            sum + getMonthlyCostFromAmount(applyTax(si.cost, subscription.taxRate), si.billingFrequency),
          0
        )
    : 0;
  const multiAnnualNative = Math.round(multiMonthlyNative * 12 * 100) / 100;
  const singleCostWithTax = applyTax(subscription.cost, subscription.taxRate);

  const handleLinkExisting = async () => {
    if (!selectedFundId) return;
    try {
      setIsSubmitting(true);
      await onLink(subscription.id, selectedFundId);
      onOpenChange(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUnlink = async () => {
    try {
      setIsSubmitting(true);
      await onLink(subscription.id, null);
      onOpenChange(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateAndLink = async () => {
    if (!newFundName.trim() || !newFundAccountId) return;
    try {
      setIsSubmitting(true);
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      const newFundId = await SavingsService.addSavingsItem({
        name: newFundName.trim(),
        accountId: newFundAccountId,
        amount: Math.max(0, Number(newFundInitialAmount) || 0),
        currency: subscription.currency || 'CAD',
        exchangeRateType: subscription.exchangeRateType || 'current',
        goal: isMultiItem ? Math.round(multiMonthlyNative * 100) / 100 : null,
        isCustomGoal: isMultiItem,
        totalCost: isMultiItem ? multiAnnualNative : singleCostWithTax,
        dueDate: isMultiItem ? null : (subscription.nextRenewalDate || null),
        recurrence: isMultiItem
          ? 'Annually'
          : mapFrequencyToSavingsRecurrence(subscription.billingFrequency),
        categoryId: newFundCategoryId !== 'none' ? newFundCategoryId : null,
        status: 'active',
        activatedAt: todayStr,
      });

      await onSinkingFundsChanged();
      await onLink(subscription.id, newFundId);

      toast({
        title: 'Sinking fund created & linked',
        description: `Created "${newFundName.trim()}" and linked it to ${subscription.serviceName}.`,
      });
      onOpenChange(false);
    } catch (error) {
      console.error('Failed to create sinking fund:', error);
      toast({
        title: 'Error',
        description: 'Could not create and link the sinking fund.',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PiggyBank className="h-5 w-5 text-primary" />
            Link Sinking Fund
          </DialogTitle>
          <DialogDescription>
            Connect <strong>{subscription.serviceName}</strong> ({formatCurrency(applyTax(subscription.cost, subscription.taxRate), subscription.currency || 'CAD')} / {subscription.billingFrequency}) to a Sinking Fund to track your reserve progress.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={mode} onValueChange={(v) => setMode(v as 'existing' | 'create')}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="existing">
              <Link2 className="h-4 w-4 mr-1.5" />
              Link Existing
            </TabsTrigger>
            <TabsTrigger value="create">
              <PlusCircle className="h-4 w-4 mr-1.5" />
              Create New Fund
            </TabsTrigger>
          </TabsList>

          <TabsContent value="existing" className="space-y-4 pt-3">
            <div className="space-y-2">
              <Label>Choose an existing Sinking Fund</Label>
              <Select value={selectedFundId} onValueChange={setSelectedFundId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a sinking fund..." />
                </SelectTrigger>
                <SelectContent>
                  {savingsItems.map(fund => (
                    <SelectItem key={fund.id} value={fund.id}>
                      {fund.name} ({formatCurrency(fund.amount || 0, fund.currency || 'CAD')} saved)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                You can link multiple subscriptions to one shared fund (e.g., &ldquo;Annual Subscriptions&rdquo;) or give each subscription its own fund.
              </p>
            </div>

            <DialogFooter className="gap-2 sm:justify-between">
              {subscription.sinkingFundId ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSubmitting}
                  onClick={handleUnlink}
                  className="text-destructive hover:text-destructive"
                >
                  <Unlink className="h-4 w-4 mr-1.5" />
                  Unlink
                </Button>
              ) : (
                <div />
              )}
              <div className="flex gap-2">
                <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={!selectedFundId || isSubmitting}
                  onClick={handleLinkExisting}
                >
                  {isSubmitting ? 'Linking...' : 'Link Fund'}
                </Button>
              </div>
            </DialogFooter>
          </TabsContent>

          <TabsContent value="create" className="space-y-4 pt-3">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="new-sf-name">Sinking Fund Name</Label>
                <Input
                  id="new-sf-name"
                  value={newFundName}
                  onChange={(e) => setNewFundName(e.target.value)}
                  placeholder="e.g., 1Password Annual"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Savings Account</Label>
                  <Select value={newFundAccountId} onValueChange={setNewFundAccountId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select account" />
                    </SelectTrigger>
                    <SelectContent>
                      {(savingsAccounts.length > 0 ? savingsAccounts : accounts).map(acc => (
                        <SelectItem key={acc.id} value={acc.id}>
                          {acc.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="new-sf-balance">Starting Saved ({subscription.currency || 'CAD'})</Label>
                  <Input
                    id="new-sf-balance"
                    type="number"
                    step="0.01"
                    min="0"
                    value={newFundInitialAmount}
                    onChange={(e) => setNewFundInitialAmount(e.target.value)}
                  />
                </div>
              </div>

              {categories.length > 0 && (
                <div className="space-y-1.5">
                  <Label>Sinking Fund Category (Optional)</Label>
                  <Select value={newFundCategoryId} onValueChange={setNewFundCategoryId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Uncategorized" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Uncategorized</SelectItem>
                      {categories.map(cat => (
                        <SelectItem key={cat.id} value={cat.id}>
                          {cat.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="rounded-md bg-secondary/50 p-3 text-xs space-y-1 text-muted-foreground">
                {isMultiItem ? (
                  <>
                    <div>
                      Multi-item monthly goal:{' '}
                      <strong className="text-foreground">
                        {formatCurrency(Math.round(multiMonthlyNative * 100) / 100, subscription.currency || 'CAD')}/mo
                      </strong>{' '}
                      (covers {formatCurrency(multiAnnualNative, subscription.currency || 'CAD')}/yr across {subscription.subItems!.filter(isBillableSubscription).length} active items)
                    </div>
                    <div>
                      Uses a steady custom monthly goal so staggered renewal dates don&apos;t spike your transfer.
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      Target goal: <strong className="text-foreground">{formatCurrency(singleCostWithTax, subscription.currency || 'CAD')}</strong>
                      {subscription.taxRate ? ` (incl. ${subscription.taxRate}% tax)` : ''}
                    </div>
                    <div>
                      Due date: <strong className="text-foreground">{subscription.nextRenewalDate}</strong> · Recurrence: <strong className="text-foreground">{mapFrequencyToSavingsRecurrence(subscription.billingFrequency)}</strong>
                    </div>
                  </>
                )}
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={!newFundName.trim() || !newFundAccountId || isSubmitting}
                onClick={handleCreateAndLink}
              >
                {isSubmitting ? 'Creating...' : 'Create & Link Fund'}
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
