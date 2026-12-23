'use client';

import { useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useFieldArray, useForm } from 'react-hook-form';
import * as z from 'zod';
import { format } from 'date-fns';
import { AlertCircle, Layers, PlusCircle, Trash2 } from 'lucide-react';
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
  SubscriptionSubItem,
  SubscriptionBillingFrequency,
  SubscriptionStatus,
  Category,
  SavingsItem,
} from '@/types';
import { useAccountDetails } from '@/hooks/use-account-details';
import { useMonthlyBudget } from '@/app/monthly-budget/hooks/use-monthly-budget';
import { useExchangeRate } from '@/hooks/use-exchange-rate';
import { useToast } from '@/hooks/use-toast';
import * as BudgetCategoryService from '@/services/budget-category-service';
import {
  BILLING_FREQUENCIES,
  SUBSCRIPTION_CATEGORY_PRESETS,
  SUBSCRIPTION_STATUSES,
  SUBSCRIPTION_TAX_RATES,
  applyTax,
  formatCad,
  formatCurrency,
  getAnnualCostCad,
  getMonthlyCostCad,
  isNonMonthlyFrequency,
} from '../lib/subscription-utils';

type CategoryWithChildren = Category & { children: CategoryWithChildren[] };

const billingFrequencyEnum = z.enum([
  'Weekly',
  'Bi-Weekly',
  'Monthly',
  'Quarterly',
  'Semi-Annually',
  'Annually',
  'Bi-Annually',
]);

const statusEnum = z.enum(['active', 'trial', 'paused', 'cancelled']);

const subItemSchema = z.object({
  id: z.string(),
  name: z.string().min(1, 'Item name is required.'),
  cost: z.coerce.number().min(0, 'Cost must be positive.'),
  billingFrequency: billingFrequencyEnum,
  nextRenewalDate: z.string().min(1, 'Renewal date is required.'),
  status: statusEnum,
  autoRenew: z.boolean(),
  notes: z.string().optional(),
});

const formSchema = z
  .object({
    accountId: z.string().min(1, 'A payment account is required.'),
    serviceName: z.string().min(2, 'Service / biller name must be at least 2 characters.'),
    category: z.string().optional(),
    hasMultipleItems: z.boolean(),
    billingFrequency: billingFrequencyEnum,
    cost: z.coerce.number().min(0, 'Cost must be a positive number.'),
    taxRate: z.coerce.number().min(0).max(100),
    currency: z.enum(['CAD', 'USD']),
    exchangeRateType: z.enum(['current', '5year', '10year']),
    nextRenewalDate: z.string(),
    status: statusEnum,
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
    subItems: z.array(subItemSchema),
  })
  .superRefine((values, ctx) => {
    if (values.hasMultipleItems) {
      if (values.subItems.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['subItems'],
          message: 'Add at least one renewal item or disable multiple items.',
        });
      }
    } else if (!values.nextRenewalDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['nextRenewalDate'],
        message: 'A renewal date is required.',
      });
    }
  });

type SubscriptionFormValues = z.infer<typeof formSchema>;

type SubscriptionFormProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  addSubscription: (item: Omit<SubscriptionItem, 'id'>) => void;
  updateSubscription: (
    id: string,
    item: Partial<Omit<SubscriptionItem, 'id'>>,
    options?: { syncLinkedFund?: boolean }
  ) => void;
  editingItem: SubscriptionItem | null;
  savingsItems: SavingsItem[];
  fundLinkCounts?: Record<string, number>;
};

function createSubItemId(): string {
  return `si_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function SubscriptionForm({
  open,
  onOpenChange,
  addSubscription,
  updateSubscription,
  editingItem,
  savingsItems,
  fundLinkCounts = {},
}: SubscriptionFormProps) {
  const { accounts, isLoading: isLoadingAccounts } = useAccountDetails();
  const { categories: budgetCategories, isLoading: isLoadingCategories } = useMonthlyBudget();
  const { exchangeRate } = useExchangeRate();
  const { toast } = useToast();
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [syncLinkedFundOnSave, setSyncLinkedFundOnSave] = useState(true);
  const [isCreatingBudgetCategory, setIsCreatingBudgetCategory] = useState(false);
  const [newBudgetCatName, setNewBudgetCatName] = useState('');
  const [newBudgetCatParentId, setNewBudgetCatParentId] = useState<string>('none');
  const [isSavingNewBudgetCat, setIsSavingNewBudgetCat] = useState(false);

  const form = useForm<SubscriptionFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      accountId: '',
      serviceName: '',
      category: '',
      hasMultipleItems: false,
      billingFrequency: 'Monthly',
      cost: 0,
      taxRate: 0,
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
      subItems: [],
    },
  });

  const { fields: subItemFields, append, remove } = useFieldArray({
    control: form.control,
    name: 'subItems',
  });

  const watchedHasMultiple = form.watch('hasMultipleItems');
  const watchedCost = form.watch('cost');
  const watchedTaxRate = form.watch('taxRate');
  const watchedFrequency = form.watch('billingFrequency');
  const watchedCurrency = form.watch('currency');
  const watchedRateType = form.watch('exchangeRateType');
  const watchedSubItems = form.watch('subItems');
  const watchedBudgetCategoryId = form.watch('budgetCategoryId');
  const watchedSinkingFundId = form.watch('sinkingFundId');

  const isOneToOneLinkedFund =
    Boolean(watchedSinkingFundId && watchedSinkingFundId !== 'none') &&
    (fundLinkCounts[watchedSinkingFundId!] || 0) <= 1;

  const previewCosts = useMemo(() => {
    const taxRateNum = Number(watchedTaxRate) || 0;
    const subtotalNative = watchedHasMultiple
      ? (watchedSubItems || [])
          .filter(si => !si.status || si.status === 'active' || si.status === 'trial')
          .reduce((sum, si) => sum + (Number(si.cost) || 0), 0)
      : Number(watchedCost) || 0;
    const totalWithTaxNative = applyTax(subtotalNative, taxRateNum);
    const taxAmountNative = Math.max(0, Math.round((totalWithTaxNative - subtotalNative) * 100) / 100);

    const item = {
      cost: Number(watchedCost) || 0,
      taxRate: taxRateNum,
      billingFrequency: watchedFrequency as SubscriptionBillingFrequency,
      currency: watchedCurrency as 'CAD' | 'USD',
      exchangeRateType: watchedRateType as 'current' | '5year' | '10year',
      subItems: watchedHasMultiple
        ? (watchedSubItems || []).map(si => ({
            ...si,
            cost: Number(si.cost) || 0,
          }))
        : undefined,
    };
    return {
      taxRateNum,
      subtotalNative,
      taxAmountNative,
      totalWithTaxNative,
      monthlyCad: getMonthlyCostCad(item, exchangeRate),
      annualCad: getAnnualCostCad(item, exchangeRate),
    };
  }, [
    watchedHasMultiple,
    watchedCost,
    watchedTaxRate,
    watchedFrequency,
    watchedCurrency,
    watchedRateType,
    watchedSubItems,
    exchangeRate,
  ]);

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

  const renderCategoryOptions = (
    nodes: CategoryWithChildren[],
    level = 0,
    options?: { disableParents?: boolean }
  ): JSX.Element[] => {
    let items: JSX.Element[] = [];
    nodes.forEach(node => {
      const isParentWithChildren = node.children.length > 0;
      const shouldDisable = Boolean(options?.disableParents && isParentWithChildren);
      items.push(
        <SelectItem
          key={node.id}
          value={node.id}
          disabled={shouldDisable}
          style={{ paddingLeft: `${1 + level * 1}rem` }}
        >
          {node.name}
          {shouldDisable ? ' (pick a subcategory)' : ''}
        </SelectItem>
      );
      if (isParentWithChildren) {
        items = items.concat(renderCategoryOptions(node.children, level + 1, options));
      }
    });
    return items;
  };

  useEffect(() => {
    if (open) {
      setSyncLinkedFundOnSave(true);
      setIsCreatingBudgetCategory(false);
      setNewBudgetCatName('');
      setNewBudgetCatParentId('none');
      if (editingItem) {
        const existingCategory = editingItem.category?.trim() || '';
        const hasSubs = Array.isArray(editingItem.subItems) && editingItem.subItems.length > 0;
        setIsCustomCategory(
          Boolean(existingCategory) && !SUBSCRIPTION_CATEGORY_PRESETS.includes(existingCategory)
        );
        form.reset({
          accountId: editingItem.accountId || accounts[0]?.id || '',
          serviceName: editingItem.serviceName,
          category: existingCategory,
          hasMultipleItems: hasSubs,
          billingFrequency: editingItem.billingFrequency,
          cost: editingItem.cost,
          taxRate: editingItem.taxRate ?? 0,
          currency: editingItem.currency || 'CAD',
          exchangeRateType: editingItem.exchangeRateType || 'current',
          nextRenewalDate: editingItem.nextRenewalDate
            ? editingItem.nextRenewalDate.split('T')[0]
            : format(new Date(), 'yyyy-MM-dd'),
          status: editingItem.status || 'active',
          autoRenew: editingItem.autoRenew ?? true,
          budgetCategoryId: editingItem.budgetCategoryId || 'none',
          includeInSinkingFund:
            editingItem.includeInSinkingFund ??
            (hasSubs
              ? editingItem.subItems!.some(si => isNonMonthlyFrequency(si.billingFrequency))
              : isNonMonthlyFrequency(editingItem.billingFrequency)),
          sinkingFundId: editingItem.sinkingFundId || 'none',
          manageUrl: editingItem.manageUrl || '',
          notes: editingItem.notes || '',
          subItems: hasSubs
            ? editingItem.subItems!.map(si => ({
                id: si.id,
                name: si.name,
                cost: si.cost,
                billingFrequency: si.billingFrequency,
                nextRenewalDate: si.nextRenewalDate ? si.nextRenewalDate.split('T')[0] : format(new Date(), 'yyyy-MM-dd'),
                status: si.status || 'active',
                autoRenew: si.autoRenew ?? true,
                notes: si.notes || '',
              }))
            : [],
        });
      } else {
        setIsCustomCategory(false);
        form.reset({
          accountId: accounts[0]?.id || '',
          serviceName: '',
          category: '',
          hasMultipleItems: false,
          billingFrequency: 'Monthly',
          cost: 0,
          taxRate: 0,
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
          subItems: [],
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

  const handleToggleMultipleItems = (enabled: boolean) => {
    form.setValue('hasMultipleItems', enabled);
    if (enabled && subItemFields.length === 0) {
      const currentCost = Number(form.getValues('cost')) || 0;
      const currentFreq = form.getValues('billingFrequency') || 'Annually';
      const currentDate = form.getValues('nextRenewalDate') || format(new Date(), 'yyyy-MM-dd');
      const currentAutoRenew = form.getValues('autoRenew') ?? true;

      append({
        id: createSubItemId(),
        name: '',
        cost: currentCost,
        billingFrequency: currentCost > 0 ? currentFreq : 'Annually',
        nextRenewalDate: currentDate,
        status: 'active',
        autoRenew: currentAutoRenew,
        notes: '',
      });

      if (!editingItem) {
        form.setValue('includeInSinkingFund', true);
      }
    }
  };

  const handleAddSubItem = () => {
    const lastFreq =
      watchedSubItems && watchedSubItems.length > 0
        ? watchedSubItems[watchedSubItems.length - 1].billingFrequency
        : 'Annually';
    append({
      id: createSubItemId(),
      name: '',
      cost: 0,
      billingFrequency: lastFreq,
      nextRenewalDate: format(new Date(), 'yyyy-MM-dd'),
      status: 'active',
      autoRenew: true,
      notes: '',
    });
  };

  const handleCreateBudgetCategory = async () => {
    const trimmed = newBudgetCatName.trim();
    if (!trimmed) return;
    try {
      setIsSavingNewBudgetCat(true);
      const parentId = newBudgetCatParentId !== 'none' ? newBudgetCatParentId : null;
      const created = await BudgetCategoryService.addCategory(trimmed, parentId);
      form.setValue('budgetCategoryId', created.id);
      setIsCreatingBudgetCategory(false);
      setNewBudgetCatName('');
      setNewBudgetCatParentId('none');
      toast({
        title: 'Budget category created',
        description: `Created "${created.name}" and selected it for this subscription.`,
      });
    } catch (error) {
      console.error('Failed to create budget category:', error);
      toast({
        title: 'Error',
        description: 'Could not create the new budget category.',
        variant: 'destructive',
      });
    } finally {
      setIsSavingNewBudgetCat(false);
    }
  };

  function onSubmit(values: SubscriptionFormValues) {
    const cleanedSubItems: SubscriptionSubItem[] = values.hasMultipleItems
      ? values.subItems.map(si => ({
          id: si.id || createSubItemId(),
          name: si.name.trim(),
          cost: Number(si.cost) || 0,
          billingFrequency: si.billingFrequency as SubscriptionBillingFrequency,
          nextRenewalDate: si.nextRenewalDate,
          status: si.status as SubscriptionStatus,
          autoRenew: si.autoRenew,
          notes: si.notes?.trim() || '',
        }))
      : [];

    const activeSubs = cleanedSubItems.filter(
      si => !si.status || si.status === 'active' || si.status === 'trial'
    );
    const pool = activeSubs.length > 0 ? activeSubs : cleanedSubItems;
    const soonestSub = [...pool].sort((a, b) =>
      a.nextRenewalDate.localeCompare(b.nextRenewalDate)
    )[0];

    const derivedCost = values.hasMultipleItems
      ? pool.reduce((sum, si) => sum + si.cost, 0)
      : values.cost;
    const derivedDate = values.hasMultipleItems
      ? soonestSub?.nextRenewalDate || format(new Date(), 'yyyy-MM-dd')
      : values.nextRenewalDate;
    const derivedFrequency = values.hasMultipleItems
      ? soonestSub?.billingFrequency || 'Annually'
      : (values.billingFrequency as SubscriptionBillingFrequency);

    const submissionData: Omit<SubscriptionItem, 'id'> = {
      accountId: values.accountId,
      serviceName: values.serviceName.trim(),
      category: values.category?.trim() || '',
      billingFrequency: derivedFrequency,
      cost: Math.round(derivedCost * 100) / 100,
      taxRate: Number(values.taxRate) || 0,
      currency: values.currency,
      exchangeRateType: values.currency === 'USD' ? values.exchangeRateType : 'current',
      nextRenewalDate: derivedDate,
      status: values.status as SubscriptionStatus,
      autoRenew: values.autoRenew,
      budgetCategoryId:
        values.budgetCategoryId && values.budgetCategoryId !== 'none'
          ? values.budgetCategoryId
          : null,
      includeInSinkingFund: values.includeInSinkingFund,
      sinkingFundId:
        values.sinkingFundId && values.sinkingFundId !== 'none' ? values.sinkingFundId : null,
      manageUrl: values.manageUrl?.trim() || '',
      notes: values.notes?.trim() || '',
      subItems: cleanedSubItems,
      type: 'Subscription',
    };

    if (editingItem) {
      updateSubscription(editingItem.id, submissionData, {
        syncLinkedFund:
          Boolean(submissionData.sinkingFundId) &&
          isOneToOneLinkedFund &&
          syncLinkedFundOnSave,
      });
    } else {
      addSubscription(submissionData);
    }
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>{editingItem ? 'Edit Subscription' : 'Add Subscription'}</DialogTitle>
          <DialogDescription>
            {editingItem
              ? 'Update billing details, renewal items, or linked accounts.'
              : 'Track a single subscription or a biller with multiple sites/plans renewing at different dates.'}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <ScrollArea className="h-[65vh] pr-4 -mr-4">
              <div className="space-y-4 pr-1">
                <FormField
                  control={form.control}
                  name="serviceName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Service / Biller Name</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g., ClouDNS, 1Password, Costco, Apple One" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                              placeholder="Enter custom category (e.g., Domains)"
                              value={field.value || ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="status"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Biller Status</FormLabel>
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
                </div>

                {/* Multi-item toggle */}
                <FormField
                  control={form.control}
                  name="hasMultipleItems"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 bg-muted/20">
                      <div className="space-y-0.5 pr-3">
                        <FormLabel className="flex items-center gap-1.5">
                          <Layers className="h-4 w-4 text-primary" />
                          Multiple renewals under this biller
                        </FormLabel>
                        <FormDescription className="text-xs">
                          Great for billers like ClouDNS or domain registrars with multiple sites or plans renewing on different dates.
                        </FormDescription>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={handleToggleMultipleItems}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />

                {/* Currency, Tax Rate & Exchange Rate (shared for both single and multi-item) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

                  <FormField
                    control={form.control}
                    name="taxRate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Tax Rate</FormLabel>
                        <Select
                          onValueChange={(val) => field.onChange(Number(val))}
                          value={String(field.value ?? 0)}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {SUBSCRIPTION_TAX_RATES.map(rate => (
                              <SelectItem key={rate.value} value={String(rate.value)}>
                                {rate.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    control={form.control}
                    name="accountId"
                    render={({ field }) => (
                      <FormItem className={watchedCurrency === 'USD' ? '' : 'sm:col-span-2'}>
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

                  {watchedCurrency === 'USD' && (
                    <FormField
                      control={form.control}
                      name="exchangeRateType"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>USD → CAD Rate</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="current">Current ({exchangeRate.toFixed(4)})</SelectItem>
                              <SelectItem value="5year">5-Year Avg (1.3344)</SelectItem>
                              <SelectItem value="10year">10-Year Avg (1.3260)</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                </div>

                {!watchedHasMultiple ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <FormField
                        control={form.control}
                        name="billingFrequency"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Billing Frequency</FormLabel>
                            <Select
                              onValueChange={(val) =>
                                handleFrequencyChange(val as SubscriptionBillingFrequency)
                              }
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
                                    {freq.shortLabel}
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
                        name="cost"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Cost ({watchedCurrency})</FormLabel>
                            <FormControl>
                              <Input type="number" step="0.01" min="0" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="nextRenewalDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Next Renewal</FormLabel>
                            <FormControl>
                              <Input type="date" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </>
                ) : (
                  <div className="space-y-3 rounded-lg border p-3 bg-card">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-sm font-semibold">
                          Renewal Items ({subItemFields.length})
                        </h4>
                        <p className="text-xs text-muted-foreground">
                          Add each domain, site, or plan billed by this provider.
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={handleAddSubItem}
                      >
                        <PlusCircle className="h-3.5 w-3.5 mr-1.5" />
                        Add Item
                      </Button>
                    </div>

                    {subItemFields.length === 0 ? (
                      <p className="text-xs text-muted-foreground text-center py-3">
                        Click &ldquo;Add Item&rdquo; to add your first renewal date.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {subItemFields.map((field, index) => (
                          <div
                            key={field.id}
                            className="rounded-md border p-3 space-y-2.5 bg-muted/20"
                          >
                            <div className="flex items-start gap-2">
                              <FormField
                                control={form.control}
                                name={`subItems.${index}.name`}
                                render={({ field: f }) => (
                                  <FormItem className="flex-1">
                                    <FormLabel className="text-xs">Site / Plan Name</FormLabel>
                                    <FormControl>
                                      <Input
                                        className="h-8 text-sm"
                                        placeholder="e.g., example.com or Premium DNS"
                                        {...f}
                                      />
                                    </FormControl>
                                    <FormMessage />
                                  </FormItem>
                                )}
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 mt-6 text-muted-foreground hover:text-destructive shrink-0"
                                title="Remove item"
                                onClick={() => remove(index)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              <FormField
                                control={form.control}
                                name={`subItems.${index}.cost`}
                                render={({ field: f }) => (
                                  <FormItem>
                                    <FormLabel className="text-xs">Cost ({watchedCurrency})</FormLabel>
                                    <FormControl>
                                      <Input
                                        className="h-8 text-sm"
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        {...f}
                                      />
                                    </FormControl>
                                    {previewCosts.taxRateNum > 0 && Number(f.value) > 0 && (
                                      <p className="text-[11px] text-muted-foreground">
                                        With {previewCosts.taxRateNum}% tax:{' '}
                                        <span className="font-medium text-foreground">
                                          {formatCurrency(applyTax(Number(f.value), previewCosts.taxRateNum), watchedCurrency)}
                                        </span>
                                      </p>
                                    )}
                                    <FormMessage />
                                  </FormItem>
                                )}
                              />

                              <FormField
                                control={form.control}
                                name={`subItems.${index}.billingFrequency`}
                                render={({ field: f }) => (
                                  <FormItem>
                                    <FormLabel className="text-xs">Frequency</FormLabel>
                                    <Select onValueChange={f.onChange} value={f.value}>
                                      <FormControl>
                                        <SelectTrigger className="h-8 text-xs">
                                          <SelectValue />
                                        </SelectTrigger>
                                      </FormControl>
                                      <SelectContent>
                                        {BILLING_FREQUENCIES.map(freq => (
                                          <SelectItem key={freq.value} value={freq.value}>
                                            {freq.shortLabel}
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
                                name={`subItems.${index}.nextRenewalDate`}
                                render={({ field: f }) => (
                                  <FormItem className="col-span-2 sm:col-span-1">
                                    <FormLabel className="text-xs">Next Renewal</FormLabel>
                                    <FormControl>
                                      <Input className="h-8 text-xs" type="date" {...f} />
                                    </FormControl>
                                    <FormMessage />
                                  </FormItem>
                                )}
                              />
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <FormField
                                control={form.control}
                                name={`subItems.${index}.status`}
                                render={({ field: f }) => (
                                  <FormItem className="flex items-center gap-2 space-y-0">
                                    <FormLabel className="text-xs text-muted-foreground">Status:</FormLabel>
                                    <Select onValueChange={f.onChange} value={f.value}>
                                      <FormControl>
                                        <SelectTrigger className="h-7 w-[110px] text-xs">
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
                                  </FormItem>
                                )}
                              />

                              <FormField
                                control={form.control}
                                name={`subItems.${index}.autoRenew`}
                                render={({ field: f }) => (
                                  <FormItem className="flex items-center gap-2 space-y-0">
                                    <FormLabel className="text-xs text-muted-foreground">Auto-renew</FormLabel>
                                    <FormControl>
                                      <Switch checked={f.value} onCheckedChange={f.onChange} />
                                    </FormControl>
                                  </FormItem>
                                )}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <FormMessage>{form.formState.errors.subItems?.message}</FormMessage>
                  </div>
                )}

                <div className="rounded-md bg-secondary/50 px-3 py-2.5 text-xs space-y-1.5">
                  {previewCosts.taxRateNum > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-border/60">
                      <span className="text-muted-foreground">
                        Subtotal {formatCurrency(previewCosts.subtotalNative, watchedCurrency)} + {previewCosts.taxRateNum}% tax ({formatCurrency(previewCosts.taxAmountNative, watchedCurrency)})
                      </span>
                      <span className="font-semibold text-sm text-foreground">
                        Total: {formatCurrency(previewCosts.totalWithTaxNative, watchedCurrency)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">
                      {watchedHasMultiple ? 'Combined CAD impact' : 'Estimated CAD impact'}
                      {previewCosts.taxRateNum > 0 ? ` (incl. ${previewCosts.taxRateNum}% tax)` : ''}:
                    </span>
                    <span className="font-medium">
                      {formatCad(previewCosts.monthlyCad)}/mo · {formatCad(previewCosts.annualCad)}/yr
                    </span>
                  </div>
                </div>

                <FormField
                  control={form.control}
                  name="budgetCategoryId"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center justify-between gap-2">
                        <FormLabel>Monthly Budget Category (Optional)</FormLabel>
                        {!isCreatingBudgetCategory && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-xs text-primary"
                            onClick={() => setIsCreatingBudgetCategory(true)}
                          >
                            <PlusCircle className="h-3.5 w-3.5 mr-1" />
                            New Category
                          </Button>
                        )}
                      </div>
                      <Select
                        onValueChange={(val) => {
                          if (val === '__create_new__') {
                            setIsCreatingBudgetCategory(true);
                            return;
                          }
                          field.onChange(val);
                        }}
                        value={field.value}
                        disabled={isLoadingCategories}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Link to a budget category" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          <SelectItem value="__create_new__" className="text-primary font-medium">
                            + Create new budget category...
                          </SelectItem>
                          {renderCategoryOptions(categoryTree, 0, { disableParents: true })}
                        </SelectContent>
                      </Select>

                      {isCreatingBudgetCategory && (
                        <div className="mt-2 rounded-md border bg-muted/30 p-3 space-y-2.5">
                          <div className="text-xs font-semibold">Create New Monthly Budget Category</div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <Input
                              className="h-8 text-sm"
                              placeholder="Category name (e.g., AI Tools)"
                              value={newBudgetCatName}
                              onChange={(e) => setNewBudgetCatName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleCreateBudgetCategory();
                                }
                              }}
                            />
                            <Select
                              value={newBudgetCatParentId}
                              onValueChange={setNewBudgetCatParentId}
                            >
                              <SelectTrigger className="h-8 text-xs">
                                <SelectValue placeholder="Parent category (optional)" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">No parent (top-level)</SelectItem>
                                {renderCategoryOptions(categoryTree)}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="flex justify-end gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 text-xs"
                              disabled={isSavingNewBudgetCat}
                              onClick={() => {
                                setIsCreatingBudgetCategory(false);
                                setNewBudgetCatName('');
                                setNewBudgetCatParentId('none');
                              }}
                            >
                              Cancel
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 text-xs"
                              disabled={!newBudgetCatName.trim() || isSavingNewBudgetCat}
                              onClick={handleCreateBudgetCategory}
                            >
                              {isSavingNewBudgetCat ? 'Creating...' : 'Create & Select'}
                            </Button>
                          </div>
                        </div>
                      )}

                      <FormDescription className="text-xs">
                        When linked (and not linked to a Sinking Fund), active subscriptions sync their monthly CAD cost and payment account into both the current and next month&apos;s budget.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {!watchedHasMultiple && (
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
                )}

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

                {watchedBudgetCategoryId &&
                  watchedBudgetCategoryId !== 'none' &&
                  watchedSinkingFundId &&
                  watchedSinkingFundId !== 'none' && (
                    <div className="flex items-start gap-2 rounded-md border border-amber-300/70 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-800 p-2.5 text-xs text-amber-900 dark:text-amber-200">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>
                        <strong>Double-counting prevented:</strong> Because this subscription is linked to a Sinking Fund, its monthly reserve is already budgeted via Sinking Funds and won&apos;t also be added to your Monthly Budget category.
                      </span>
                    </div>
                  )}

                {editingItem && isOneToOneLinkedFund && (
                  <div className="flex flex-row items-center justify-between rounded-lg border p-3 bg-muted/20">
                    <div className="space-y-0.5 pr-3">
                      <FormLabel>Sync changes to linked Sinking Fund</FormLabel>
                      <FormDescription className="text-xs">
                        Automatically update the linked Sinking Fund&apos;s goal, currency, due date, and active status when you save.
                      </FormDescription>
                    </div>
                    <Switch
                      checked={syncLinkedFundOnSave}
                      onCheckedChange={setSyncLinkedFundOnSave}
                    />
                  </div>
                )}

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
