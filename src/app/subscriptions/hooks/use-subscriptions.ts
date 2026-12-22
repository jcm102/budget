'use client';

import { useState, useEffect, useCallback } from 'react';
import type { SubscriptionItem } from '@/types';
import { useToast } from '@/hooks/use-toast';
import * as SubscriptionService from '@/services/subscription-service';

export function useSubscriptions() {
  const [subscriptions, setSubscriptions] = useState<SubscriptionItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();

  const fetchSubscriptions = useCallback(async () => {
    try {
      setIsLoading(true);
      const fetchedItems = await SubscriptionService.getSubscriptions('all');
      setSubscriptions(fetchedItems);
    } catch (error) {
      console.error('Failed to load subscriptions:', error);
      toast({
        title: 'Error',
        description: 'Failed to load subscriptions from the database.',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchSubscriptions();
  }, [fetchSubscriptions]);

  const addSubscription = useCallback(async (itemData: Omit<SubscriptionItem, 'id'>) => {
    try {
      await SubscriptionService.addSubscription(itemData);
      await fetchSubscriptions();
      toast({
        title: 'Subscription added',
        description: `${itemData.serviceName} has been added to your subscriptions.`,
      });
    } catch (error) {
      console.error('Failed to add subscription:', error);
      toast({
        title: 'Error',
        description: 'Failed to add the new subscription.',
        variant: 'destructive',
      });
    }
  }, [toast, fetchSubscriptions]);

  const updateSubscription = useCallback(async (
    id: string,
    itemData: Partial<Omit<SubscriptionItem, 'id'>>,
    options?: { syncLinkedFund?: boolean }
  ) => {
    try {
      await SubscriptionService.updateSubscription(id, itemData);
      let syncNote = '';
      if (options?.syncLinkedFund) {
        const res = await SubscriptionService.syncLinkedSinkingFund(id);
        if (res.synced && res.fundName) {
          syncNote = ` Synced changes to Sinking Fund "${res.fundName}".`;
        }
      }
      await fetchSubscriptions();
      toast({
        title: 'Subscription updated',
        description: `Your changes have been saved.${syncNote}`,
      });
    } catch (error) {
      console.error('Failed to update subscription:', error);
      toast({
        title: 'Error',
        description: 'Failed to update the subscription.',
        variant: 'destructive',
      });
    }
  }, [toast, fetchSubscriptions]);

  const syncLinkedFund = useCallback(async (subscriptionId: string) => {
    try {
      const res = await SubscriptionService.syncLinkedSinkingFund(subscriptionId);
      if (res.synced) {
        toast({
          title: 'Sinking Fund synced',
          description: `Updated "${res.fundName}" to match subscription cost, date, and status.`,
        });
      }
      return res.synced;
    } catch (error) {
      console.error('Failed to sync linked sinking fund:', error);
      toast({
        title: 'Error',
        description: 'Could not sync the linked Sinking Fund.',
        variant: 'destructive',
      });
      return false;
    }
  }, [toast]);

  const markRenewedWithFund = useCallback(async (options: {
    item: SubscriptionItem;
    subItemId?: string;
    withdrawFromFund: boolean;
    advanceFundDueDate: boolean;
  }) => {
    try {
      const result = await SubscriptionService.renewSubscriptionWithSinkingFund({
        subscriptionId: options.item.id,
        subItemId: options.subItemId,
        withdrawFromFund: options.withdrawFromFund,
        advanceFundDueDate: options.advanceFundDueDate,
      });
      await fetchSubscriptions();
      const targetName = result.subItemName
        ? `${options.item.serviceName} — ${result.subItemName}`
        : options.item.serviceName;
      const fundSuffix =
        options.withdrawFromFund && result.fundName
          ? ` and updated Sinking Fund "${result.fundName}"`
          : '';
      toast({
        title: 'Marked as renewed',
        description: `${targetName} advanced to ${result.nextRenewalDate}${fundSuffix}.`,
      });
    } catch (error) {
      console.error('Failed to renew subscription with fund:', error);
      toast({
        title: 'Error',
        description: 'Failed to complete renewal.',
        variant: 'destructive',
      });
    }
  }, [toast, fetchSubscriptions]);

  const markRenewed = useCallback(async (item: SubscriptionItem, subItemId?: string) => {
    try {
      const result = await SubscriptionService.renewSubscription(item.id, subItemId);
      await fetchSubscriptions();
      const targetName = result.subItemName
        ? `${item.serviceName} — ${result.subItemName}`
        : item.serviceName;
      toast({
        title: 'Marked as renewed',
        description: `${targetName} next renewal advanced to ${result.nextRenewalDate}.`,
      });
    } catch (error) {
      console.error('Failed to renew subscription:', error);
      toast({
        title: 'Error',
        description: 'Failed to advance renewal date.',
        variant: 'destructive',
      });
    }
  }, [toast, fetchSubscriptions]);

  const deleteSubscription = useCallback(async (id: string) => {
    try {
      setSubscriptions(prev => prev.filter(s => s.id !== id));
      await SubscriptionService.deleteSubscription(id);
      toast({
        title: 'Subscription deleted',
        description: 'The subscription has been removed.',
      });
    } catch (error) {
      console.error('Failed to delete subscription:', error);
      await fetchSubscriptions();
      toast({
        title: 'Error',
        description: 'Failed to delete the subscription.',
        variant: 'destructive',
      });
    }
  }, [toast, fetchSubscriptions]);

  return {
    subscriptions,
    isLoading,
    addSubscription,
    updateSubscription,
    markRenewed,
    markRenewedWithFund,
    syncLinkedFund,
    deleteSubscription,
    fetchSubscriptions,
  };
}
