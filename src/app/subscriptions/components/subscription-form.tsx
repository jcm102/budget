'use client';

import { useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import * as z from 'zod';
import { format } from 'date-fns';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ScrollArea } from '@/components/ui/scroll-area';
import type {
  SubscriptionItem,
  SubscriptionBillingFrequency,
  SubscriptionStatus,
  Category,
  SavingsItem,
} from '@/types';
import { useAccountDetails } from '@/hooks/use-account-details';
import { useMonthlyBudget } from '@/app/monthly-budget/hooks/use-monthly-budget';
import { useExchangeRate } from '@/hooks/use-exchange-rate';
import {
  BILLING_FREQUENCIES,
  SUBSCRIPTION_CATEGORY_PRESETS,
  SUBSCRIPTION_STATUSES,
  formatCad,
  getAnnualCostCad,
  getMonthlyCostCad,
  isNonMonthlyFrequency,
} from '../lib/subscription-utils';

type CategoryWithChildren = Category & { children: CategoryWithChildren[] };

const formSchema = z.object({
  accountId: z.string().min(1, 'A payment account is required.'),
  serviceName: z.string().min(2, 'Service name must be at least 2 characters.'),
  category: z.string().optional(),
  billingFrequency: z.enum([
    'Weekly',
    'Bi-Weekly',
    'Monthly',
    'Quarterly',
    'Semi-Annually',
    'Annually',
    'Bi-Annually',
  ]),
  cost: z.coerce.number().min(0, 'Cost must be a positive number.'),
  currency: z.enum(['CAD', 'USD']),
  exchangeRateType: z.enum(['current', '5year', '10year']),
  nextRenewalDate: z.string().min(1, 'A renewal date is required.'),
  status: z.enum(['active', 'trial', 'paused', 'cancelled']),
  autoRenew: z.boolean(),
  budgetCategoryId: z.string().optional(),
  includeInSinkingFund: z.boolean(),
  sinkingFundId: z.string().optional(),
  manageUrl: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || /^https?:\/\/.+/i.test(val),
      'Must be a valid URL starting with http:// or https://'
    ),
  notes: z.string().optional(),
});

type SubscriptionFormValues = z.infer<typeof formSchema>;

type SubscriptionFormProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  addSubscription: (item: Omit<SubscriptionItem, 'id'>) => void;
  updateSubscription: (id: string, item: Partial<Omit<SubscriptionItem, 'id'>>) => void;
  editingItem: SubscriptionItem | null;
  savingsItems: SavingsItem[];
};

export function SubscriptionForm({
  open,
  onOpenChange,
  addSubscription,
  updateSubscription,
  editingItem,
  savingsItems,
}: SubscriptionFormProps) {
  const { accounts, isLoading: isLoadingAccounts } = useAccountDetails();
  const { categories: budgetCategories, isLoading: isLoadingCategories } = useMonthlyBudget();
  const { exchangeRate } = useExchangeRate();
  const [isCustomCategory, setIsCustomCategory] = useState(false);

  const form = useForm<SubscriptionFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      accountId: '',
      serviceName: '',
      category: '',
      billingFrequency: 'Monthly',
      cost: 0,
      currency: 'CAD',
      exchangeRateType: 'current',
      nextRenewalDate: format(new Date(), 'yyyy-MM-dd'),
      status: 'active',
      autoRenew: true,
      budgetCategoryId: 'none',
      includeInSinkingFund: false,
      sinkingFundId: 'none',
      manageUrl: '',
      notes: '',
    },
  });

  const watchedCost = form.watch('cost');
  const watchedFrequency = form.watch('billingFrequency');
  const watchedCurrency = form.watch('currency');
  const watchedRateType = form.watch('exchangeRateType');

  const previewCosts = useMemo(() => {
    const costNum = Number(watchedCost) || 0;
    const item = {
      cost: costNum,
      billingFrequency: watchedFrequency as SubscriptionBillingFrequency,
      currency: watchedCurrency as 'CAD' | 'USD',
      exchangeRateType: watchedRateType as 'current' | '5year' | '10year',
    };
    return {
      monthlyCad: getMonthlyCostCad(item, exchangeRate),
      annualCad: getAnnualCostCad(item, exchangeRate),
    };
  }, [watchedCost, watchedFrequency, watchedCurrency, watchedRateType, exchangeRate]);

  const categoryTree = useMemo(() => {
    const buildTree = (parentId: string | null = null): CategoryWithChildren[] => {
      return budgetCategories
        .filter(c => (c.parentId ?? null) === parentId)
        .map(c => ({
          ...c,
          children: buildTree(c.id),
        }));
    };
    return buildTree(null);
  }, [budgetCategories]);

  const renderCategoryOptions = (nodes: CategoryWithChildren[], level = 0): JSX.Element[] => {
    let options: JSX.Element[] = [];
    nodes.forEach(node => {
      options.push(
        <SelectItem key={node.id} value={node.id} style={{ paddingLeft: `${1 + level * 1}rem` }}>
          {node.name}
        </SelectItem>
      );
      if (node.children.length > 0) {
        options = options.concat(renderCategoryOptions(node.children, level + 1));
      }
    });
    return options;
  };

  useEffect(() => {
    if (open) {
      if (editingItem) {
        const existingCategory = editingItem.category?.trim() || '';
        setIsCustomCategory(
          Boolean(existingCategory) && !SUBSCRIPTION_CATEGORY_PRESETS.includes(existingCategory)
        );
        form.reset({
          accountId: editingItem.accountId || accounts[0]?.id || '',
          serviceName: editingItem.serviceName,
          category: existingCategory,
          billingFrequency: editingItem.billingFrequency,
          cost: editingItem.cost,
          currency: editingItem.currency || 'CAD',
          exchangeRateType: editingItem.exchangeRateType || 'current',
          nextRenewalDate: editingItem.nextRenewalDate ? editingItem.nextRenewalDate.split('T')[0] : format(new Date(), 'yyyy-MM-dd'),
          status: editingItem.status || 'active',
          autoRenew: editingItem.autoRenew ?? true,
          budgetCategoryId: editingItem.budgetCategoryId || 'none',
          includeInSinkingFund:
            editingItem.includeInSinkingFund ?? isNonMonthlyFrequency(editingItem.billingFrequency),
          sinkingFundId: editingItem.sinkingFundId || 'none',
          manageUrl: editingItem.manageUrl || '',
          notes: editingItem.notes || '',
        });
      } else {
        setIsCustomCategory(false);
        form.reset({
          accountId: accounts[0]?.id || '',
          serviceName: '',
          category: '',
          billingFrequency: 'Monthly',
          cost: 0,
          currency: 'CAD',
          exchangeRateType: 'current',
          nextRenewalDate: format(new Date(), 'yyyy-MM-dd'),
          status: 'active',
          autoRenew: true,
          budgetCategoryId: 'none',
          includeInSinkingFund: false,
          sinkingFundId: 'none',
          manageUrl: '',
          notes: '',
        });
      }
    }
  }, [editingItem, open, form, accounts]);

  const handleFrequencyChange = (nextFreq: SubscriptionBillingFrequency) => {
    form.setValue('billingFrequency', nextFreq);
    if (!editingItem) {
      form.setValue('includeInSinkingFund', isNonMonthlyFrequency(nextFreq));
    }
  };

  function onSubmit(values: SubscriptionFormValues) {
    const submissionData: Omit<SubscriptionItem, 'id'> = {
      accountId: values.accountId,
      serviceName: values.serviceName.trim(),
      category: values.category?.trim() || '',
      billingFrequency: values.billingFrequency as SubscriptionBillingFrequency,
      cost: values.cost,
      currency: values.currency,
      exchangeRateType: values.currency === 'USD' ? values.exchangeRateType : 'current',
      nextRenewalDate: values.nextRenewalDate,
      status: values.status as SubscriptionStatus,
      autoRenew: values.autoRenew,
      budgetCategoryId: values.budgetCategoryId && values.budgetCategoryId !== 'none' ? values.budgetCategoryId : null,
      includeInSinkingFund: values.includeInSinkingFund,
      sinkingFundId: values.sinkingFundId && values.sinkingFundId !== 'none' ? values.sinkingFundId : null,
      manageUrl: values.manageUrl?.trim() || '',
      notes: values.notes?.trim() || '',
      type: 'Subscription',
    };

    if (editingItem) {
      updateSubscription(editingItem.id, submissionData);
    } else {
      addSubscription(submissionData);
    }
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{editingItem ? 'Edit Subscription' : 'Add Subscription'}</DialogTitle>
          <DialogDescription>
            {editingItem
              ? 'Update billing details, renewal date, or linked accounts.'
              : 'Track a monthly, quarterly, annual, or multi-year subscription.'}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <ScrollArea className="h-[62vh] pr-4 -mr-4">
              <div className="space-y-4 pr-1">
                <FormField
                  control={form.control}
                  name="serviceName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Service Name</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g., 1Password, Costco, Apple One" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="category"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Category (Optional)</FormLabel>
                      <Select
                        value={
                          isCustomCategory
                            ? '__custom__'
                            : field.value && SUBSCRIPTION_CATEGORY_PRESETS.includes(field.value)
                              ? field.value
                              : 'none'
                        }
                        onValueChange={(val) => {
                          if (val === '__custom__') {
                            setIsCustomCategory(true);
                            if (SUBSCRIPTION_CATEGORY_PRESETS.includes(field.value || '')) {
                              field.onChange('');
                            }
                          } else if (val === 'none') {
                            setIsCustomCategory(false);
                            field.onChange('');
                          } else {
                            setIsCustomCategory(false);
                            field.onChange(val);
                          }
                        }}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Choose a category..." />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="none">None (use Budget Category)</SelectItem>
                          {SUBSCRIPTION_CATEGORY_PRESETS.map(preset => (
                            <SelectItem key={preset} value={preset}>
                              {preset}
                            </SelectItem>
                          ))}
                          <SelectItem value="__custom__">Custom category...</SelectItem>
                        </SelectContent>
                      </Select>
                      {isCustomCategory && (
                        <FormControl>
                          <Input
                            className="mt-2"
                            placeholder="Enter custom category (e.g., Domains, Pets)"
                            value={field.value || ''}
                            onChange={field.onChange}
                          />
                        </FormControl>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    control={form.control}
                    name="status"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Status</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {SUBSCRIPTION_STATUSES.map(s => (
                              <SelectItem key={s.value} value={s.value}>
                                {s.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="billingFrequency"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Billing Frequency</FormLabel>
                        <Select
                          onValueChange={(val) => handleFrequencyChange(val as SubscriptionBillingFrequency)}
                          value={field.value}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {BILLING_FREQUENCIES.map(freq => (
                              <SelectItem key={freq.value} value={freq.value}>
                                {freq.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <FormField
                    control={form.control}
                    name="cost"
                    render={({ field }) => (
                      <FormItem className="col-span-1 sm:col-span-2">
                        <FormLabel>Cost per Cycle</FormLabel>
                        <FormControl>
                          <Input type="number" step="0.01" min="0" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="currency"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Currency</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="CAD">CAD ($)</SelectItem>
                            <SelectItem value="USD">USD ($)</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {watchedCurrency === 'USD' && (
                  <FormField
                    control={form.control}
                    name="exchangeRateType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>USD → CAD Exchange Rate</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="current">Current Rate ({exchangeRate.toFixed(4)})</SelectItem>
                            <SelectItem value="5year">5-Year Avg (1.3344)</SelectItem>
                            <SelectItem value="10year">10-Year Avg (1.3260)</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                <div className="rounded-md bg-secondary/50 px-3 py-2 text-xs flex items-center justify-between">
                  <span className="text-muted-foreground">Estimated CAD impact:</span>
                  <span className="font-medium">
                    {formatCad(previewCosts.monthlyCad)}/mo · {formatCad(previewCosts.annualCad)}/yr
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    control={form.control}
                    name="nextRenewalDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Next Renewal Date</FormLabel>
                        <FormControl>
                          <Input type="date" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="accountId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Payment Account / Card</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value} disabled={isLoadingAccounts}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select an account" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {accounts.map(account => (
                              <SelectItem key={account.id} value={account.id}>
                                {account.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="budgetCategoryId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Monthly Budget Category (Optional)</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value} disabled={isLoadingCategories}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Link to a budget category" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          {renderCategoryOptions(categoryTree)}
                        </SelectContent>
                      </Select>
                      <FormDescription className="text-xs">
                        When linked, active subscriptions sync their monthly CAD cost into that budget category.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="autoRenew"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3">
                      <div className="space-y-0.5">
                        <FormLabel>Auto-Renew Enabled</FormLabel>
                        <FormDescription className="text-xs">
                          Turn off if this subscription requires manual renewal or is set to cancel at period end.
                        </FormDescription>
                      </div>
                      <FormControl>
                        <Switch checked={field.value} onCheckedChange={field.onChange} />
                      </FormControl>
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="includeInSinkingFund"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3">
                      <div className="space-y-0.5">
                        <FormLabel>Track in Monthly Set-Aside Planner</FormLabel>
                        <FormDescription className="text-xs">
                          Recommended for quarterly, semi-annual, and annual renewals so you save ahead.
                        </FormDescription>
                      </div>
                      <FormControl>
                        <Switch checked={field.value} onCheckedChange={field.onChange} />
                      </FormControl>
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="sinkingFundId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Linked Sinking Fund (Optional)</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="None linked" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          {savingsItems.map(fund => (
                            <SelectItem key={fund.id} value={fund.id}>
                              {fund.name} ({fund.currency})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="manageUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Manage / Cancel URL (Optional)</FormLabel>
                      <FormControl>
                        <Input type="url" placeholder="https://account.example.com/billing" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="notes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Notes (Optional)</FormLabel>
                      <FormControl>
                        <Textarea
                          rows={2}
                          placeholder="Login email, family sharing details, promo end date..."
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </ScrollArea>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit">{editingItem ? 'Save Changes' : 'Add Subscription'}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
