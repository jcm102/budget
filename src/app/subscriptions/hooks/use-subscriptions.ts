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

  const updateSubscription = useCallback(async (id: string, itemData: Partial<Omit<SubscriptionItem, 'id'>>) => {
    try {
      await SubscriptionService.updateSubscription(id, itemData);
      await fetchSubscriptions();
      toast({
        title: 'Subscription updated',
        description: 'Your changes have been saved.',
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
    deleteSubscription,
    fetchSubscriptions,
  };
}
