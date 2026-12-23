'use client';

import { useEffect, useMemo } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useFieldArray, useForm } from 'react-hook-form';
import * as z from 'zod';
import { format } from 'date-fns';
import { CalendarDays, PlusCircle, Trash2 } from 'lucide-react';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import type { SavingsItem, SavingsRecurrence, SinkingFundMilestone } from '@/types';
import { useAccountDetails } from '@/hooks/use-account-details';
import { useSinkingFundCategories } from '@/hooks/use-sinking-fund-categories';
import { useSelectedAccount } from '@/hooks/use-selected-account';
import { parseLocalDate } from '../lib/sinking-fund-utils';

const milestoneSchema = z.object({
  id: z.string(),
  label: z.string().optional(),
  dueDate: z.string().min(1, 'Due date is required.'),
  amount: z.coerce.number().min(0.01, 'Amount must be greater than 0.'),
  completed: z.boolean(),
});

const formSchema = z
  .object({
    name: z.string().min(2, 'Fund name must be at least 2 characters.'),
    accountId: z.string().min(1, 'An account is required.'),
    amount: z.coerce.number().min(0, 'Amount must be a positive number.'),
    currency: z.enum(['CAD', 'USD']),
    exchangeRateType: z.enum(['current', '5year', '10year']).optional(),
    goal: z.coerce.number().min(0),
    isCustomGoal: z.boolean(),
    totalCost: z.coerce.number().min(0),
    dueDate: z.string().optional(),
    recurrence: z.enum([
      'None',
      'Quarterly',
      'Semi-Annually',
      'Annually',
      'Bi-Annually',
      'Semi-Annually (Custom)',
    ]),
    primaryPaymentMonth: z.coerce.number().min(0),
    secondaryPaymentMonth: z.coerce.number().min(0),
    categoryId: z.string().optional(),
    status: z.enum(['active', 'inactive']),
    activatedAt: z.string().optional(),
    hasMultipleDates: z.boolean(),
    milestones: z.array(milestoneSchema),
  })
  .superRefine((values, ctx) => {
    if (values.hasMultipleDates && values.milestones.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['milestones'],
        message: 'Add at least one target date or turn off Multiple Target Dates.',
      });
    }
  });

type SinkingFundFormValues = z.infer<typeof formSchema>;

type SinkingFundFormProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  addSavingsItem: (item: Omit<SavingsItem, 'id' | 'monthlyAmount'>) => void;
  updateSavingsItem: (id: string, item: Partial<Omit<SavingsItem, 'id' | 'monthlyAmount'>>) => void;
  editingItem: SavingsItem | null;
  prefillItem?: Partial<SavingsItem>;
};

function createMilestoneId(): string {
  return `ms_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

const formatCurrency = (amount: number, currency: 'CAD' | 'USD' = 'CAD') =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
  }).format(amount);

export function SinkingFundForm({
  open,
  onOpenChange,
  addSavingsItem,
  updateSavingsItem,
  editingItem,
  prefillItem,
}: SinkingFundFormProps) {
  const { accounts, isLoading: isLoadingAccounts } = useAccountDetails();
  const { categories, isLoading: isLoadingCategories } = useSinkingFundCategories();
  const { selectedAccountId } = useSelectedAccount();

  const savingsAccounts = useMemo(() => accounts.filter(a => a.type === 'Savings'), [accounts]);

  const defaultAccountId = useMemo(() => {
    if (savingsAccounts.find(a => a.id === selectedAccountId)) return selectedAccountId;
    const eq = savingsAccounts.find(a => a.name.toLowerCase().includes('sinking'));
    return eq?.id || savingsAccounts[0]?.id || '';
  }, [savingsAccounts, selectedAccountId]);

  const form = useForm<SinkingFundFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: '',
      accountId: defaultAccountId || '',
      amount: 0,
      currency: 'CAD',
      exchangeRateType: 'current',
      goal: 0,
      isCustomGoal: false,
      totalCost: 0,
      dueDate: '',
      recurrence: 'None',
      primaryPaymentMonth: 0,
      secondaryPaymentMonth: 6,
      categoryId: '',
      status: 'active',
      activatedAt: format(new Date(), 'yyyy-MM-dd'),
      hasMultipleDates: false,
      milestones: [],
    },
  });

  const { fields: milestoneFields, append, remove } = useFieldArray({
    control: form.control,
    name: 'milestones',
  });

  const recurrence = form.watch('recurrence');
  const isCustomGoal = form.watch('isCustomGoal');
  const status = form.watch('status');
  const hasMultipleDates = form.watch('hasMultipleDates');
  const watchedCurrency = form.watch('currency');
  const watchedMilestones = form.watch('milestones');

  const milestoneSummary = useMemo(() => {
    const active = (watchedMilestones || [])
      .filter(m => !m.completed && Boolean(m.dueDate))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const total = active.reduce((sum, m) => sum + (Number(m.amount) || 0), 0);
    return {
      count: active.length,
      total,
      next: active[0] || null,
    };
  }, [watchedMilestones]);

  useEffect(() => {
    if (open) {
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      if (editingItem) {
        const hasMilestones =
          Array.isArray(editingItem.milestones) && editingItem.milestones.length > 0;
        form.reset({
          name: editingItem.name,
          accountId: editingItem.accountId,
          amount: editingItem.amount ?? 0,
          currency: editingItem.currency,
          exchangeRateType: editingItem.exchangeRateType || 'current',
          goal: editingItem.goal ?? 0,
          isCustomGoal: editingItem.isCustomGoal || false,
          totalCost: editingItem.totalCost ?? 0,
          dueDate: editingItem.dueDate ? editingItem.dueDate.split('T')[0] : '',
          recurrence: editingItem.recurrence || 'None',
          primaryPaymentMonth: editingItem.primaryPaymentMonth ?? 0,
          secondaryPaymentMonth: editingItem.secondaryPaymentMonth ?? 6,
          categoryId: editingItem.categoryId || '',
          status: editingItem.status || 'active',
          activatedAt: editingItem.activatedAt ? editingItem.activatedAt.split('T')[0] : todayStr,
          hasMultipleDates: hasMilestones,
          milestones: hasMilestones
            ? editingItem.milestones!.map(m => ({
                id: m.id,
                label: m.label || '',
                dueDate: m.dueDate ? m.dueDate.split('T')[0] : todayStr,
                amount: m.amount || 0,
                completed: Boolean(m.completed),
              }))
            : [],
        });
      } else if (prefillItem) {
        const hasMilestones =
          Array.isArray(prefillItem.milestones) && prefillItem.milestones.length > 0;
        form.reset({
          name: prefillItem.name || '',
          accountId: prefillItem.accountId || defaultAccountId || '',
          amount: 0,
          currency: prefillItem.currency || 'CAD',
          exchangeRateType: prefillItem.exchangeRateType || 'current',
          goal: prefillItem.goal || 0,
          isCustomGoal: prefillItem.isCustomGoal || false,
          totalCost: prefillItem.totalCost || 0,
          dueDate: prefillItem.dueDate ? prefillItem.dueDate.split('T')[0] : '',
          recurrence: prefillItem.recurrence || 'None',
          primaryPaymentMonth: prefillItem.primaryPaymentMonth || 0,
          secondaryPaymentMonth: prefillItem.secondaryPaymentMonth || 6,
          categoryId: prefillItem.categoryId || '',
          status: prefillItem.status || 'active',
          activatedAt: prefillItem.activatedAt ? prefillItem.activatedAt.split('T')[0] : todayStr,
          hasMultipleDates: hasMilestones,
          milestones: hasMilestones
            ? prefillItem.milestones!.map(m => ({
                id: m.id,
                label: m.label || '',
                dueDate: m.dueDate ? m.dueDate.split('T')[0] : todayStr,
                amount: m.amount || 0,
                completed: Boolean(m.completed),
              }))
            : [],
        });
      } else {
        form.reset({
          name: '',
          accountId: defaultAccountId || '',
          amount: 0,
          currency: 'CAD',
          exchangeRateType: 'current',
          goal: 0,
          isCustomGoal: false,
          totalCost: 0,
          dueDate: '',
          recurrence: 'None',
          primaryPaymentMonth: 0,
          secondaryPaymentMonth: 6,
          categoryId: '',
          status: 'active',
          activatedAt: todayStr,
          hasMultipleDates: false,
          milestones: [],
        });
      }
    }
  }, [editingItem, open, form, defaultAccountId, prefillItem]);

  const handleToggleMultipleDates = (enabled: boolean) => {
    form.setValue('hasMultipleDates', enabled);
    if (enabled && milestoneFields.length === 0) {
      const existingCost = Number(form.getValues('totalCost')) || 0;
      const existingDate = form.getValues('dueDate') || format(new Date(), 'yyyy-MM-dd');
      append({
        id: createMilestoneId(),
        label: 'Payment 1',
        dueDate: existingDate,
        amount: existingCost > 0 ? existingCost : 0,
        completed: false,
      });
      append({
        id: createMilestoneId(),
        label: 'Payment 2',
        dueDate: '',
        amount: existingCost > 0 ? existingCost : 0,
        completed: false,
      });
    }
  };

  const handleAddMilestone = () => {
    const nextIdx = milestoneFields.length + 1;
    const prevAmount =
      watchedMilestones && watchedMilestones.length > 0
        ? Number(watchedMilestones[watchedMilestones.length - 1].amount) || 0
        : 0;
    append({
      id: createMilestoneId(),
      label: `Payment ${nextIdx}`,
      dueDate: '',
      amount: prevAmount,
      completed: false,
    });
  };

  function onSubmit(values: SinkingFundFormValues) {
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    let activatedAt = values.activatedAt;

    if (values.status === 'active') {
      if (!activatedAt || (editingItem && editingItem.status === 'inactive')) {
        activatedAt = todayStr;
      }
    } else {
      activatedAt = undefined;
    }

    const cleanedMilestones: SinkingFundMilestone[] = values.hasMultipleDates
      ? [...values.milestones]
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
          .map(m => ({
            id: m.id || createMilestoneId(),
            dueDate: m.dueDate,
            amount: Math.round((Number(m.amount) || 0) * 100) / 100,
            label: m.label?.trim() || '',
            completed: Boolean(m.completed),
          }))
      : [];

    const nextActiveMilestone = cleanedMilestones.find(m => !m.completed) || cleanedMilestones[0];

    const submissionData: Omit<SavingsItem, 'id' | 'monthlyAmount'> = {
      name: values.name.trim(),
      accountId: values.accountId,
      amount: values.amount,
      currency: values.currency,
      exchangeRateType: values.exchangeRateType || 'current',
      status: values.status,
      activatedAt: activatedAt || undefined,
      recurrence: values.hasMultipleDates ? 'None' : (values.recurrence as SavingsRecurrence),
      primaryPaymentMonth: values.primaryPaymentMonth,
      secondaryPaymentMonth: values.secondaryPaymentMonth,
      categoryId: values.categoryId || null,
      isCustomGoal: values.isCustomGoal,
      goal: values.isCustomGoal ? values.goal || null : null,
      totalCost: values.hasMultipleDates
        ? nextActiveMilestone?.amount || null
        : values.totalCost || null,
      dueDate: values.hasMultipleDates
        ? nextActiveMilestone?.dueDate || null
        : values.dueDate || null,
      milestones: cleanedMilestones,
      ...(editingItem?.previousCycles ? { previousCycles: editingItem.previousCycles } : {}),
    };

    if (editingItem) {
      updateSavingsItem(editingItem.id, submissionData);
    } else {
      addSavingsItem(submissionData);
    }
    onOpenChange(false);
  }

  const monthOptions = Array.from({ length: 12 }, (_, i) => ({
    value: i,
    label: new Date(0, i).toLocaleString('default', { month: 'long' }),
  }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{editingItem ? 'Edit Sinking Fund' : 'Add New Sinking Fund'}</DialogTitle>
          <DialogDescription>
            {editingItem
              ? 'Update the details or scheduled target dates for this sinking fund.'
              : 'Create a sinking fund for a single due date or multiple scheduled payment dates.'}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="max-h-[65vh] overflow-y-auto pr-2 -mr-2">
              <div className="space-y-4 pr-1">
                <FormField
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-sm">
                      <div className="space-y-0.5">
                        <FormLabel className="text-base font-semibold">Active Fund</FormLabel>
                        <p className="text-xs text-muted-foreground">
                          {field.value === 'active'
                            ? 'Fund is active and included in monthly target calculations.'
                            : 'Fund is inactive and paused.'}
                        </p>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value === 'active'}
                          onCheckedChange={(checked) => field.onChange(checked ? 'active' : 'inactive')}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />

                {status === 'active' && (
                  <FormField
                    control={form.control}
                    name="activatedAt"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Date Marked Active</FormLabel>
                        <FormControl>
                          <Input type="date" {...field} value={field.value || ''} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Fund Name</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g., Extra Car Payments, Car Maintenance" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    control={form.control}
                    name="accountId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Account</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value} disabled={isLoadingAccounts}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select an account" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {savingsAccounts.map(account => (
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

                  <FormField
                    control={form.control}
                    name="categoryId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Category</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value} disabled={isLoadingCategories}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select a category" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {categories.map(cat => (
                              <SelectItem key={cat.id} value={cat.id}>
                                {cat.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <FormField
                    control={form.control}
                    name="amount"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Current Balance</FormLabel>
                        <FormControl>
                          <Input type="number" step="0.01" {...field} />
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
                            <SelectItem value="CAD">CAD</SelectItem>
                            <SelectItem value="USD">USD</SelectItem>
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
                        <FormLabel>USD Conversion Rate Mode</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value || 'current'}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="current">Current Rate (from Settings)</SelectItem>
                            <SelectItem value="5year">5-Year Average (1.3344)</SelectItem>
                            <SelectItem value="10year">10-Year Average (1.3260)</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                {/* Multiple Target Dates toggle */}
                <FormField
                  control={form.control}
                  name="hasMultipleDates"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 bg-muted/20">
                      <div className="space-y-0.5 pr-3">
                        <FormLabel className="flex items-center gap-1.5">
                          <CalendarDays className="h-4 w-4 text-primary" />
                          Multiple Target Dates
                        </FormLabel>
                        <FormDescription className="text-xs">
                          Save for multiple payouts in one fund (e.g., extra car payments due March 1 and August 1).
                        </FormDescription>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={handleToggleMultipleDates}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />

                {!hasMultipleDates ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <FormField
                        control={form.control}
                        name="totalCost"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Total Cost / Goal</FormLabel>
                            <FormControl>
                              <Input type="number" step="0.01" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="dueDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Due Date (Optional)</FormLabel>
                            <FormControl>
                              <Input type="date" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <FormField
                      control={form.control}
                      name="recurrence"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Recurrence (for ongoing funds)</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select recurrence pattern" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="None">None (One-time Goal)</SelectItem>
                              <SelectItem value="Annually">Annually</SelectItem>
                              <SelectItem value="Semi-Annually">Semi-Annually (Jan/Jul)</SelectItem>
                              <SelectItem value="Semi-Annually (Custom)">Semi-Annually (Custom)</SelectItem>
                              <SelectItem value="Quarterly">Quarterly</SelectItem>
                              <SelectItem value="Bi-Annually">Bi-Annually</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    {recurrence === 'Semi-Annually (Custom)' && (
                      <div className="grid grid-cols-2 gap-4">
                        <FormField
                          control={form.control}
                          name="primaryPaymentMonth"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>First Month</FormLabel>
                              <Select
                                onValueChange={(val) => field.onChange(parseInt(val))}
                                value={String(field.value)}
                              >
                                <FormControl>
                                  <SelectTrigger>
                                    <SelectValue />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  {monthOptions.map(opt => (
                                    <SelectItem key={opt.value} value={String(opt.value)}>
                                      {opt.label}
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
                          name="secondaryPaymentMonth"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Second Month</FormLabel>
                              <Select
                                onValueChange={(val) => field.onChange(parseInt(val))}
                                value={String(field.value)}
                              >
                                <FormControl>
                                  <SelectTrigger>
                                    <SelectValue />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  {monthOptions.map(opt => (
                                    <SelectItem key={opt.value} value={String(opt.value)}>
                                      {opt.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-3 rounded-lg border p-3 bg-card">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-sm font-semibold">
                          Target Dates ({milestoneFields.length})
                        </h4>
                        <p className="text-xs text-muted-foreground">
                          Monthly pacing automatically focuses on the next upcoming date, then rolls to the next.
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs shrink-0"
                        onClick={handleAddMilestone}
                      >
                        <PlusCircle className="h-3.5 w-3.5 mr-1.5" />
                        Add Date
                      </Button>
                    </div>

                    <div className="space-y-2.5">
                      {milestoneFields.map((field, index) => (
                        <div
                          key={field.id}
                          className="rounded-md border p-2.5 space-y-2 bg-muted/20"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <FormField
                              control={form.control}
                              name={`milestones.${index}.label`}
                              render={({ field: f }) => (
                                <FormItem>
                                  <FormLabel className="text-xs">Label (Optional)</FormLabel>
                                  <FormControl>
                                    <Input className="h-8 text-xs" placeholder="e.g., Payment 1" {...f} />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <FormField
                              control={form.control}
                              name={`milestones.${index}.dueDate`}
                              render={({ field: f }) => (
                                <FormItem>
                                  <FormLabel className="text-xs">Target Date</FormLabel>
                                  <FormControl>
                                    <Input className="h-8 text-xs" type="date" {...f} />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <FormField
                              control={form.control}
                              name={`milestones.${index}.amount`}
                              render={({ field: f }) => (
                                <FormItem>
                                  <FormLabel className="text-xs">Amount ({watchedCurrency})</FormLabel>
                                  <FormControl>
                                    <Input
                                      className="h-8 text-xs"
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      {...f}
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          </div>
                          <div className="flex items-center justify-between pt-0.5">
                            <FormField
                              control={form.control}
                              name={`milestones.${index}.completed`}
                              render={({ field: f }) => (
                                <FormItem className="flex items-center space-x-2 space-y-0">
                                  <FormControl>
                                    <Checkbox
                                      checked={f.value}
                                      onCheckedChange={(checked) => f.onChange(Boolean(checked))}
                                    />
                                  </FormControl>
                                  <FormLabel className="text-xs font-normal text-muted-foreground cursor-pointer">
                                    Completed / Paid out
                                  </FormLabel>
                                </FormItem>
                              )}
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                              onClick={() => remove(index)}
                            >
                              <Trash2 className="h-3.5 w-3.5 mr-1" />
                              Remove
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {milestoneSummary.count > 0 && (
                      <div className="rounded-md bg-secondary/50 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                        <span className="text-muted-foreground">
                          {milestoneSummary.count} upcoming · Total:{' '}
                          <strong className="text-foreground">
                            {formatCurrency(milestoneSummary.total, watchedCurrency)}
                          </strong>
                        </span>
                        {milestoneSummary.next && (
                          <span className="text-muted-foreground">
                            Next:{' '}
                            <strong className="text-foreground">
                              {format(parseLocalDate(milestoneSummary.next.dueDate), 'MMM d, yyyy')}
                            </strong>{' '}
                            ({formatCurrency(Number(milestoneSummary.next.amount) || 0, watchedCurrency)})
                          </span>
                        )}
                      </div>
                    )}
                    <FormMessage>{form.formState.errors.milestones?.message}</FormMessage>
                  </div>
                )}

                <FormField
                  control={form.control}
                  name="isCustomGoal"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-sm">
                      <div className="space-y-0.5">
                        <FormLabel>Set Custom Monthly Goal</FormLabel>
                      </div>
                      <FormControl>
                        <Switch checked={field.value} onCheckedChange={field.onChange} />
                      </FormControl>
                    </FormItem>
                  )}
                />

                {isCustomGoal && (
                  <FormField
                    control={form.control}
                    name="goal"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Monthly Contribution Goal</FormLabel>
                        <FormControl>
                          <Input type="number" step="0.01" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit">{editingItem ? 'Save Changes' : 'Add Fund'}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
