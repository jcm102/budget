

'use client';

import { useEffect, useState, useMemo } from 'react';
import { format } from 'date-fns';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useFieldArray } from 'react-hook-form';
import * as z from 'zod';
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
  SelectGroup,
  SelectLabel,
} from '@/components/ui/select';
import type { BudgetItem, BudgetItemType, BudgetItemFrequency, Category } from '@/types';
import { useIncomeCategories } from '@/hooks/use-income-categories';
import { useAccountDetails } from '@/hooks/use-transferees';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useGoals } from '@/app/savings/hooks/use-goals';
import { useDebt } from '@/app/debt/hooks/use-debt';
import * as GoalService from '@/services/goal-service';
import * as DebtService from '@/app/debt/services/debt-service';
import { useToast } from '@/hooks/use-toast';
import { Loader2, PlusCircle, Trash2, ChevronsUpDown, RefreshCw, Calculator, Send } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Switch } from '@/components/ui/switch';
import { useMonthlyBudget } from '@/app/monthly-budget/hooks/use-monthly-budget';
import { Separator } from '@/components/ui/separator';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

type CategoryWithChildren = Category & { children: CategoryWithChildren[] };

type FlatSplitCategoryOption = {
  id: string;
  fullName: string;
  isSubItem: boolean;
  subItemName?: string;
  budgetedAmount: number;
};

const EXTERNAL_ETRANSFER_VALUE = '__external_etransfer__';
const EXTERNAL_ETRANSFER_PREFIX = 'E-Transfer: ';
const EXTERNAL_ETRANSFER_FALLBACK = 'E-Transfer (External)';

function isExternalTransferDestination(transferTo?: string | null): boolean {
  if (!transferTo) return false;
  return (
    transferTo.startsWith(EXTERNAL_ETRANSFER_PREFIX) ||
    transferTo === EXTERNAL_ETRANSFER_FALLBACK
  );
}

function extractExternalRecipient(transferTo?: string | null): string {
  if (!transferTo) return '';
  if (transferTo.startsWith(EXTERNAL_ETRANSFER_PREFIX)) {
    return transferTo.slice(EXTERNAL_ETRANSFER_PREFIX.length).trim();
  }
  if (transferTo === EXTERNAL_ETRANSFER_FALLBACK) return '';
  return '';
}

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);

function SplitCategoryPicker({
  value,
  budgetItemName,
  options,
  onSelect,
}: {
  value: string;
  budgetItemName: string;
  options: FlatSplitCategoryOption[];
  onSelect: (option: FlatSplitCategoryOption) => void;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return options;
    return options.filter(opt => opt.fullName.toLowerCase().includes(q));
  }, [options, searchQuery]);

  const selected = useMemo(
    () =>
      options.find(
        c =>
          c.id === value &&
          (budgetItemName ? c.isSubItem && c.subItemName === budgetItemName : !c.isSubItem)
      ),
    [options, value, budgetItemName]
  );

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen} modal={true}>
      <PopoverTrigger asChild>
        <FormControl>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            className={cn(
              'h-8 text-xs justify-between font-normal w-full px-2 text-left',
              !value && 'text-muted-foreground'
            )}
          >
            <span className="truncate">
              {selected ? selected.fullName : 'Select a category / sub-item'}
            </span>
            <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
          </Button>
        </FormControl>
      </PopoverTrigger>
      <PopoverContent
        className="w-[380px] p-2"
        align="start"
        onWheel={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
      >
        <Input
          placeholder="Search categories and sub-items..."
          className="h-8 text-xs mb-2"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
        />
        <div
          className="max-h-[220px] overflow-y-auto overscroll-contain pr-1"
          onWheel={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
        >
          {filtered.length > 0 ? (
            <div className="space-y-0.5">
              {filtered.map(cat => {
                const isSelected =
                  value === cat.id &&
                  (cat.isSubItem ? budgetItemName === cat.subItemName : !budgetItemName);
                return (
                  <button
                    key={cat.isSubItem ? `${cat.id}-${cat.subItemName}` : cat.id}
                    type="button"
                    className={cn(
                      'w-full text-left px-2 py-1.5 text-xs rounded hover:bg-accent hover:text-accent-foreground transition-colors flex items-center justify-between gap-2',
                      isSelected && 'bg-accent font-medium text-accent-foreground'
                    )}
                    onClick={() => {
                      onSelect(cat);
                      setIsOpen(false);
                      setSearchQuery('');
                    }}
                  >
                    <span className="truncate">{cat.fullName}</span>
                    {cat.budgetedAmount > 0 && (
                      <span className="text-[11px] text-muted-foreground shrink-0">
                        {formatCurrency(cat.budgetedAmount)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="text-xs text-center py-4 text-muted-foreground">
              No categories found.
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function PaCategoryPicker({
  value,
  options,
  onChange,
}: {
  value: string | undefined;
  options: { id: string; fullName: string }[];
  onChange: (val: string) => void;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return options;
    return options.filter(cat => cat.fullName.toLowerCase().includes(q));
  }, [options, searchQuery]);

  const selected = useMemo(() => options.find(c => c.id === value), [options, value]);

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen} modal={true}>
      <PopoverTrigger asChild>
        <FormControl>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            className={cn(
              'h-10 justify-between font-normal w-full px-3 text-left',
              !value && 'text-muted-foreground'
            )}
          >
            <span className="truncate">
              {selected ? selected.fullName : value === 'null-value' || !value ? 'None' : 'Select a category'}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </FormControl>
      </PopoverTrigger>
      <PopoverContent
        className="w-[320px] p-2"
        align="start"
        onWheel={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
      >
        <Input
          placeholder="Search categories..."
          className="h-8 text-xs mb-2"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
        />
        <div
          className="max-h-[220px] overflow-y-auto overscroll-contain pr-1"
          onWheel={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={cn(
              'w-full text-left px-2 py-1.5 text-xs rounded hover:bg-accent hover:text-accent-foreground transition-colors',
              (value === 'null-value' || !value) && 'bg-accent font-medium text-accent-foreground'
            )}
            onClick={() => {
              onChange('null-value');
              setIsOpen(false);
              setSearchQuery('');
            }}
          >
            None
          </button>
          {filtered.length > 0 && (
            <div className="space-y-0.5 mt-1 pt-1 border-t">
              {filtered.map(cat => (
                <button
                  key={cat.id}
                  type="button"
                  className={cn(
                    'w-full text-left px-2 py-1.5 text-xs rounded hover:bg-accent hover:text-accent-foreground transition-colors',
                    value === cat.id && 'bg-accent font-medium text-accent-foreground'
                  )}
                  onClick={() => {
                    onChange(cat.id);
                    setIsOpen(false);
                    setSearchQuery('');
                  }}
                >
                  {cat.fullName}
                </button>
              ))}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

const formSchema = z.object({
    description: z.string().min(2, 'Description must be at least 2 characters.'),
    category: z.string().min(1, 'Category is required.'),
    amount: z.coerce.number().min(0.01, 'Amount must be greater than 0.'),
    type: z.enum(['Income', 'Debt Payments', 'Transfers', 'Pre-Authorized Payments']),
    date: z.string().min(1, 'A date is required.'),
    frequency: z.enum(['One-Time', 'Weekly', 'Bi-Weekly', 'Monthly', 'Monthly (Last Day)']),
    transferTo: z.string().optional(),
    transferFrom: z.string().optional(),
    destinationAccountId: z.string().optional(),
    forNextMonth: z.boolean().optional(),
    budgetCategoryId: z.string().optional(),
    // New fields for allocation
    allocationType: z.enum(['none', 'goal', 'debt']).default('none'),
    allocationTargetId: z.string().optional(),
    allocationAmount: z.coerce.number().optional(),
    splits: z.array(z.object({
      id: z.string().optional(),
      type: z.enum(['expense', 'transfer', 'income']),
      amount: z.coerce.number().min(0.01, 'Amount must be greater than 0.'),
      categoryId: z.string().optional(),
      budgetItemName: z.string().optional(),
      destinationAccountId: z.string().optional(),
    })).optional(),
  }).refine(data => {
    if (data.type === 'Transfers') {
      return !!data.transferTo && !!data.transferFrom;
    }
    return true;
  }, {
    message: 'Both "Source" and "Destination" accounts are required for transfers.',
    path: ['transferTo'],
  }).refine(data => {
    if (data.type === 'Income') {
        return !!data.destinationAccountId;
    }
    return true;
  }, {
      message: 'Destination account is required for income.',
      path: ['destinationAccountId'],
  });

type BudgetFormProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  addBudgetItem: (item: Omit<BudgetItem, 'id'>) => void;
  updateBudgetItem: (id: string, item: Omit<BudgetItem, 'id'>, updateType?: 'instance' | 'pattern') => void;
  editingItem: BudgetItem | null;
  month?: string;
  defaultType?: BudgetItemType;
};

export function BudgetForm({
  open,
  onOpenChange,
  addBudgetItem,
  updateBudgetItem,
  editingItem,
  month,
  defaultType = 'Income',
}: BudgetFormProps) {
  const { categories: incomeCategories } = useIncomeCategories();
  const { categories: budgetCategories, budgetItems: monthlyBudgetItems } = useMonthlyBudget(month);
  const { accounts: transferees } = useAccountDetails();
  const { goals, fetchGoals } = useGoals();
  const { debts, fetchDebts } = useDebt();
  const [split, setSplit] = useState({ savings: 0, charity: 0, fun: 0 });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingUpdate, setPendingUpdate] = useState<any | null>(null);
  const [isExternalDest, setIsExternalDest] = useState(false);
  const [externalRecipient, setExternalRecipient] = useState('');
  const { toast } = useToast();
  
  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      description: '',
      category: defaultType === 'Income' ? '' : 'N/A',
      amount: 0,
      type: defaultType,
      date: format(new Date(), 'yyyy-MM-dd'),
      frequency: defaultType === 'Transfers' ? 'Monthly' : 'One-Time',
      transferFrom: '',
      transferTo: '',
      destinationAccountId: '',
      forNextMonth: false,
      budgetCategoryId: '',
      allocationType: 'none',
      allocationTargetId: '',
      allocationAmount: 0,
      splits: [],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'splits'
  });

  const itemType = form.watch('type');
  const category = form.watch('category');
  const amount = form.watch('amount');
  const allocationType = form.watch('allocationType');
  const watchedSplits = form.watch('splits') || [];

  const showCalculator = itemType === 'Income' && category === 'Misc. Income';

  useEffect(() => {
    if (showCalculator) {
      const splitAmount = parseFloat((amount / 3).toFixed(2));
      setSplit({
        savings: splitAmount,
        charity: splitAmount,
        fun: splitAmount,
      });
      // Automatically set the allocation amount to the full savings portion
      if (form.getValues('allocationAmount') !== splitAmount) {
        form.setValue('allocationAmount', splitAmount);
      }
    } else {
      // Reset allocation when calculator is not shown
      if (form.getValues('allocationType') !== 'none') {
        form.setValue('allocationType', 'none');
      }
      if (form.getValues('allocationTargetId') !== '') {
        form.setValue('allocationTargetId', '');
      }
      if (form.getValues('allocationAmount') !== 0) {
        form.setValue('allocationAmount', 0);
      }
    }
  }, [amount, showCalculator, form]);
  
  useEffect(() => {
    if (open) {
      if (editingItem) {
        const external = isExternalTransferDestination(editingItem.transferTo);
        setIsExternalDest(external);
        setExternalRecipient(external ? extractExternalRecipient(editingItem.transferTo) : '');
        form.reset({
          description: editingItem.description,
          category: editingItem.category || (editingItem.type === 'Income' ? '' : 'N/A'),
          amount: editingItem.amount,
          type: editingItem.type,
          date: editingItem.date.split('T')[0],
          frequency: editingItem.frequency || 'One-Time',
          transferFrom: editingItem.transferFrom || '',
          transferTo: editingItem.transferTo || '',
          destinationAccountId: editingItem.destinationAccountId || '',
          forNextMonth: editingItem.forNextMonth || false,
          budgetCategoryId: editingItem.budgetCategoryId || '',
          allocationType: 'none',
          allocationTargetId: '',
          allocationAmount: 0,
          splits: editingItem.splits || [],
        });
      } else {
        setIsExternalDest(false);
        setExternalRecipient('');
        form.reset({
          description: '',
          category: defaultType === 'Income' ? '' : 'N/A',
          amount: 0,
          type: defaultType,
          date: month ? `${month}-01` : format(new Date(), 'yyyy-MM-dd'),
          frequency: defaultType === 'Transfers' ? 'Monthly' : 'One-Time',
          transferFrom: '',
          transferTo: '',
          destinationAccountId: '',
          forNextMonth: false,
          budgetCategoryId: '',
          allocationType: 'none',
          allocationTargetId: '',
          allocationAmount: 0,
          splits: [],
        });
      }
    }
  }, [editingItem, open, form, defaultType, month]);

  useEffect(() => {
    if (itemType !== 'Income') {
      if (form.getValues('category') !== 'N/A') form.setValue('category', 'N/A');
      if (form.getValues('destinationAccountId') !== undefined) form.setValue('destinationAccountId', undefined);
      if (form.getValues('forNextMonth') !== false) form.setValue('forNextMonth', false);
    } else {
      const currentCategory = form.getValues('category');
      if (currentCategory === 'N/A') {
        form.setValue('category', '');
      }
    }
    if (itemType !== 'Transfers') {
      if (form.getValues('transferFrom') !== undefined) form.setValue('transferFrom', undefined);
      if (form.getValues('transferTo') !== undefined) form.setValue('transferTo', undefined);
    }
    if (itemType !== 'Pre-Authorized Payments') {
      if (form.getValues('budgetCategoryId') !== undefined) form.setValue('budgetCategoryId', undefined);
    }
  }, [itemType, form]);


  async function onSubmit(values: z.infer<typeof formSchema>) {
    setIsSubmitting(true);

    if (values.type === 'Transfers' && values.splits && values.splits.length > 0) {
      const splitsSum = values.splits.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
      if (Math.abs(splitsSum - values.amount) > 0.01) {
        toast({
          title: 'Split Total Mismatch',
          description: `The sum of the splits (${formatCurrency(splitsSum)}) must equal the total transfer amount (${formatCurrency(values.amount)}). Click "Set Total from Splits" to match them automatically.`,
          variant: 'destructive',
        });
        setIsSubmitting(false);
        return;
      }
    }

    const submissionData = {
      ...values,
      type: values.type as BudgetItemType,
      frequency: values.frequency as BudgetItemFrequency,
      budgetCategoryId: values.budgetCategoryId === 'null-value' ? null : values.budgetCategoryId,
      splits: values.type === 'Transfers' ? values.splits?.map(s => ({ ...s, id: s.id || Math.random().toString(36).substring(2, 9) })) : undefined
    };
    
    // Handle allocation logic
    if (showCalculator && values.allocationType !== 'none' && values.allocationTargetId && values.allocationAmount && values.allocationAmount > 0) {
        try {
            const { allocationType, allocationTargetId, allocationAmount } = values;
            if (allocationType === 'goal') {
                const goalToUpdate = goals.find(g => g.id === allocationTargetId);
                if (goalToUpdate) {
                    await GoalService.addToGoal(allocationTargetId, allocationAmount);
                    toast({
                        title: 'Goal Updated!',
                        description: `${formatCurrency(allocationAmount)} was added to "${goalToUpdate.name}".`
                    });
                    await fetchGoals();
                }
            } else if (allocationType === 'debt') {
                const debtToUpdate = debts.find(d => d.id === allocationTargetId);
                 if (debtToUpdate) {
                    await DebtService.addExtraPayment(allocationTargetId, values.date.substring(0, 7), allocationAmount);
                    toast({
                        title: 'Debt Updated!',
                        description: `An extra payment of ${formatCurrency(allocationAmount)} was made to "${debtToUpdate.name}".`
                    });
                    await fetchDebts();
                 }
            }
        } catch (error) {
             console.error("Failed to allocate funds:", error);
             toast({
                title: 'Allocation Error',
                description: 'Could not allocate the funds as requested.',
                variant: 'destructive',
            });
        }
    }


    if (editingItem && editingItem.id.includes('-')) {
      setPendingUpdate(submissionData);
    } else {
      if (editingItem) {
        updateBudgetItem(editingItem.id, submissionData);
      } else {
        addBudgetItem(submissionData);
      }
      setIsSubmitting(false);
      onOpenChange(false);
    }
  }

  const getBreakdownOptions = (categoryId: string) => {
    const budgetItem = monthlyBudgetItems.find((b: any) => b.categoryId === categoryId);
    return budgetItem?.breakdown?.filter((b: any) => b.name !== 'Default') || [];
  };

  const categoryTree = useMemo(() => {
    const buildTree = (parentId: string | null = null): CategoryWithChildren[] => {
        return budgetCategories
            .filter(c =>
              parentId === null
                ? !c.parentId || c.parentId === 'null' || c.parentId === 'undefined'
                : c.parentId === parentId
            )
            .sort((a, b) => a.name.localeCompare(b.name))
            .map(c => ({
                ...c,
                children: buildTree(c.id),
            }));
    };
    return buildTree(null);
  }, [budgetCategories]);

  const flatSplitCategories = useMemo<FlatSplitCategoryOption[]>(() => {
    const flatten = (nodes: CategoryWithChildren[], parentName = ''): FlatSplitCategoryOption[] => {
      let list: FlatSplitCategoryOption[] = [];
      nodes.forEach(node => {
        const fullName = parentName ? `${parentName} > ${node.name}` : node.name;
        const budgetItem = monthlyBudgetItems.find((b: any) => b.categoryId === node.id);
        const categoryBudgeted = Number(budgetItem?.budgeted ?? budgetItem?.amount ?? 0) || 0;
        const subItems = budgetItem?.breakdown?.filter((b: any) => b.name !== 'Default') || [];

        if (subItems.length > 0) {
          subItems.forEach((sub: any) => {
            list.push({
              id: node.id,
              isSubItem: true,
              subItemName: sub.name,
              fullName: `${fullName} > ${sub.name}`,
              budgetedAmount: Number(sub.amount) || 0,
            });
          });
          list.push({
            id: node.id,
            isSubItem: false,
            fullName,
            budgetedAmount: categoryBudgeted,
          });
        } else if (node.children.length === 0) {
          list.push({
            id: node.id,
            isSubItem: false,
            fullName,
            budgetedAmount: categoryBudgeted,
          });
        }

        if (node.children && node.children.length > 0) {
          list = list.concat(flatten(node.children, fullName));
        }
      });
      return list;
    };
    return flatten(categoryTree);
  }, [categoryTree, monthlyBudgetItems]);

  const flatPaCategories = useMemo(() => {
    const flatten = (nodes: CategoryWithChildren[], parentName = ''): { id: string; fullName: string }[] => {
      let list: { id: string; fullName: string }[] = [];
      nodes.forEach(node => {
        const fullName = parentName ? `${parentName} > ${node.name}` : node.name;
        list.push({ id: node.id, fullName });
        if (node.children && node.children.length > 0) {
          list = list.concat(flatten(node.children, fullName));
        }
      });
      return list;
    };
    return flatten(categoryTree);
  }, [categoryTree]);

  const handleSetTotalFromSplits = () => {
    const splitsSum = watchedSplits.reduce((sum, s) => sum + (Number(s?.amount) || 0), 0);
    const rounded = Math.round(splitsSum * 100) / 100;
    if (rounded > 0) {
      form.setValue('amount', rounded, { shouldValidate: true });
    }
  };

  const handlePullLatestBudgetAmounts = () => {
    const currentSplits = form.getValues('splits') || [];
    let updatedCount = 0;
    const nextSplits = currentSplits.map(s => {
      if (s.type !== 'expense' || !s.categoryId) return s;
      const match = flatSplitCategories.find(
        opt =>
          opt.id === s.categoryId &&
          (s.budgetItemName ? opt.isSubItem && opt.subItemName === s.budgetItemName : !opt.isSubItem)
      );
      if (match && match.budgetedAmount > 0) {
        updatedCount++;
        return { ...s, amount: Math.round(match.budgetedAmount * 100) / 100 };
      }
      return s;
    });

    form.setValue('splits', nextSplits, { shouldValidate: true });
    const newTotal = Math.round(nextSplits.reduce((sum, s) => sum + (Number(s.amount) || 0), 0) * 100) / 100;
    if (newTotal > 0) {
      form.setValue('amount', newTotal, { shouldValidate: true });
    }
    toast({
      title: updatedCount > 0 ? 'Budget amounts pulled' : 'No matching budget amounts found',
      description:
        updatedCount > 0
          ? `Updated ${updatedCount} ${updatedCount === 1 ? 'split' : 'splits'} from Monthly Budget and set total to ${formatCurrency(newTotal)}.`
          : 'Make sure each expense split has a Monthly Budget category selected.',
    });
  };

  const hasExpenseSplits = watchedSplits.some(s => s?.type === 'expense' && s?.categoryId);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle>{editingItem ? 'Edit Item' : 'Add New Item'}</DialogTitle>
          <DialogDescription>
            {editingItem ? 'Update the details for your budget item.' : 'Fill in the details for your new budget item.'}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col flex-1 min-h-0 gap-4 overflow-hidden">
            <div className="flex-1 min-h-0 overflow-y-auto pr-2">
                <div className="space-y-4">
                    <FormField control={form.control} name="type" render={({ field }) => (
                        <FormItem>
                        <FormLabel>Type</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value} value={field.value}>
                            <FormControl>
                            <SelectTrigger><SelectValue placeholder="Select item type" /></SelectTrigger>
                            </FormControl>
                            <SelectContent>
                            <SelectItem value="Income">Income</SelectItem>
                            <SelectItem value="Debt Payments">Debt Payments</SelectItem>
                            <SelectItem value="Transfers">Transfers</SelectItem>
                            <SelectItem value="Pre-Authorized Payments">Pre-Authorized Payments</SelectItem>
                            </SelectContent>
                        </Select>
                        <FormMessage />
                        </FormItem>
                    )}
                    />
                    <FormField control={form.control} name="description" render={({ field }) => (
                        <FormItem>
                        <FormLabel>Description</FormLabel>
                        <FormControl><Input placeholder={itemType === 'Transfers' ? 'e.g., Transfer to Eric (Mortgage & Utilities)' : 'e.g., Monthly Salary'} {...field} /></FormControl>
                        <FormMessage />
                        </FormItem>
                    )}
                    />
                    {itemType === 'Income' && (
                        <>
                            <FormField control={form.control} name="category" render={({ field }) => (
                                <FormItem>
                                <FormLabel>Category</FormLabel>
                                    <Select onValueChange={field.onChange} defaultValue={field.value} value={field.value}>
                                    <FormControl>
                                        <SelectTrigger><SelectValue placeholder="Select a category" /></SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                        {incomeCategories.map(category => (
                                        <SelectItem key={category.id} value={category.name}>{category.name}</SelectItem>
                                        ))}
                                    </SelectContent>
                                    </Select>
                                <FormMessage />
                                </FormItem>
                            )}
                            />
                            <FormField control={form.control} name="destinationAccountId" render={({ field }) => (
                                <FormItem>
                                <FormLabel>Destination Account</FormLabel>
                                <Select onValueChange={field.onChange} value={field.value}>
                                    <FormControl>
                                    <SelectTrigger><SelectValue placeholder="Select destination account" /></SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                    {transferees.filter(t => t.type !== 'Credit').map(t => (
                                        <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                                    ))}
                                    </SelectContent>
                                </Select>
                                <FormMessage />
                                </FormItem>
                            )}
                            />
                            <FormField
                                control={form.control}
                                name="forNextMonth"
                                render={({ field }) => (
                                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-sm">
                                    <div className="space-y-0.5">
                                        <FormLabel>For Next Month&apos;s Budget</FormLabel>
                                        <FormMessage />
                                    </div>
                                    <FormControl>
                                        <Switch
                                        checked={field.value}
                                        onCheckedChange={field.onChange}
                                        />
                                    </FormControl>
                                    </FormItem>
                                )}
                                />
                        </>
                    )}
                    <FormField control={form.control} name="amount" render={({ field }) => (
                        <FormItem>
                        <div className="flex items-center justify-between">
                          <FormLabel>Amount</FormLabel>
                          {itemType === 'Transfers' && watchedSplits.length > 0 && (
                            <Button
                              type="button"
                              variant="link"
                              className="h-auto p-0 text-xs text-primary"
                              onClick={handleSetTotalFromSplits}
                            >
                              <Calculator className="mr-1 h-3 w-3" />
                              Set Total from Splits ({formatCurrency(watchedSplits.reduce((sum, s) => sum + (Number(s?.amount) || 0), 0))})
                            </Button>
                          )}
                        </div>
                        <FormControl><Input type="number" step="0.01" {...field} /></FormControl>
                        <FormMessage />
                        </FormItem>
                    )}
                    />

                    {showCalculator && (
                        <Card className="bg-secondary/50">
                            <CardHeader className="p-4">
                                <CardTitle className="text-base">Found Money: Split & Allocate</CardTitle>
                            </CardHeader>
                            <CardContent className="p-4 pt-0 text-sm space-y-4">
                                <div className="space-y-2">
                                    <div className="flex justify-between">
                                        <span className="text-muted-foreground">Charity:</span>
                                        <span className="font-medium">{formatCurrency(split.charity)}</span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span className="text-muted-foreground">Fun:</span>
                                        <span className="font-medium">{formatCurrency(split.fun)}</span>
                                    </div>
                                </div>
                                <div className="space-y-3">
                                    <Label>Allocate Savings/Debt Portion ({formatCurrency(split.savings)})</Label>
                                    <FormField
                                        control={form.control}
                                        name="allocationType"
                                        render={({ field }) => (
                                            <FormItem>
                                            <FormControl>
                                                <RadioGroup
                                                onValueChange={field.onChange}
                                                value={field.value}
                                                className="flex gap-4"
                                                >
                                                    <FormItem className="flex items-center space-x-2 space-y-0">
                                                        <FormControl><RadioGroupItem value="goal" /></FormControl>
                                                        <FormLabel className="font-normal">Goal</FormLabel>
                                                    </FormItem>
                                                    <FormItem className="flex items-center space-x-2 space-y-0">
                                                        <FormControl><RadioGroupItem value="debt" /></FormControl>
                                                        <FormLabel className="font-normal">Debt</FormLabel>
                                                    </FormItem>
                                                </RadioGroup>
                                            </FormControl>
                                            </FormItem>
                                        )}
                                    />

                                    {allocationType !== 'none' && (
                                        <div className="flex gap-2">
                                            <FormField
                                                control={form.control}
                                                name="allocationTargetId"
                                                render={({ field }) => (
                                                    <FormItem className="flex-grow">
                                                        <Select onValueChange={field.onChange} value={field.value}>
                                                            <FormControl>
                                                                <SelectTrigger>
                                                                    <SelectValue placeholder={`Select ${allocationType}`} />
                                                                </SelectTrigger>
                                                            </FormControl>
                                                            <SelectContent>
                                                                {allocationType === 'goal' && goals.map(goal => (
                                                                    <SelectItem key={goal.id} value={goal.id}>{goal.name}</SelectItem>
                                                                ))}
                                                                {allocationType === 'debt' && debts.map(debt => (
                                                                    <SelectItem key={debt.id} value={debt.id}>{debt.name}</SelectItem>
                                                                ))}
                                                            </SelectContent>
                                                        </Select>
                                                    </FormItem>
                                                )}
                                            />
                                            <FormField
                                                control={form.control}
                                                name="allocationAmount"
                                                render={({ field }) => (
                                                    <FormItem>
                                                        <FormControl>
                                                            <Input 
                                                                type="number" 
                                                                step="0.01" 
                                                                {...field} 
                                                                className="w-28" 
                                                                placeholder="Amount"
                                                                onChange={(e) => {
                                                                    const value = e.target.value;
                                                                    field.onChange(value === '' ? '' : parseFloat(value) || 0);
                                                                }}
                                                            />
                                                        </FormControl>
                                                    </FormItem>
                                                )}
                                            />
                                        </div>
                                    )}
                                </div>
                            </CardContent>
                        </Card>
                    )}


                    {itemType === 'Transfers' && (
                    <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <FormField control={form.control} name="transferFrom" render={({ field }) => (
                              <FormItem>
                              <FormLabel>Source Account</FormLabel>
                              <Select onValueChange={field.onChange} defaultValue={field.value} value={field.value}>
                                  <FormControl>
                                      <SelectTrigger><SelectValue placeholder="Select a source" /></SelectTrigger>
                                  </FormControl>
                                  <SelectContent>
                                      {transferees.map(t => (
                                      <SelectItem key={t.id} value={t.name}>{t.name}</SelectItem>
                                      ))}
                                  </SelectContent>
                                  </Select>
                              <FormMessage />
                              </FormItem>
                          )}
                          />
                          <FormField control={form.control} name="transferTo" render={({ field }) => (
                              <FormItem>
                              <FormLabel>Destination</FormLabel>
                              <Select
                                value={isExternalDest ? EXTERNAL_ETRANSFER_VALUE : (field.value || '')}
                                onValueChange={(val) => {
                                  if (val === EXTERNAL_ETRANSFER_VALUE) {
                                    setIsExternalDest(true);
                                    const formatted = externalRecipient.trim()
                                      ? `${EXTERNAL_ETRANSFER_PREFIX}${externalRecipient.trim()}`
                                      : EXTERNAL_ETRANSFER_FALLBACK;
                                    field.onChange(formatted);
                                  } else {
                                    setIsExternalDest(false);
                                    setExternalRecipient('');
                                    field.onChange(val);
                                  }
                                }}
                              >
                                  <FormControl>
                                      <SelectTrigger><SelectValue placeholder="Select account or E-Transfer" /></SelectTrigger>
                                  </FormControl>
                                  <SelectContent>
                                      <SelectGroup>
                                        <SelectLabel className="text-[10px] font-bold text-primary px-2 py-1">External Payment</SelectLabel>
                                        <SelectItem value={EXTERNAL_ETRANSFER_VALUE}>
                                          E-Transfer (External Recipient)
                                        </SelectItem>
                                      </SelectGroup>
                                      <SelectGroup>
                                        <SelectLabel className="text-[10px] font-bold text-muted-foreground px-2 py-1">My Accounts</SelectLabel>
                                        {transferees.map(t => (
                                        <SelectItem key={t.id} value={t.name}>{t.name}</SelectItem>
                                        ))}
                                      </SelectGroup>
                                  </SelectContent>
                                  </Select>
                              <FormMessage />
                              </FormItem>
                          )}
                          />
                        </div>

                        {isExternalDest && (
                          <div className="rounded-lg border bg-secondary/25 p-3 space-y-1.5">
                            <Label htmlFor="external-recipient" className="text-xs font-medium flex items-center gap-1.5">
                              <Send className="h-3.5 w-3.5 text-primary" />
                              E-Transfer Recipient (no account balance tracked)
                            </Label>
                            <Input
                              id="external-recipient"
                              className="h-8 text-xs bg-background"
                              placeholder="e.g., Eric"
                              value={externalRecipient}
                              onChange={(e) => {
                                const next = e.target.value;
                                setExternalRecipient(next);
                                form.setValue(
                                  'transferTo',
                                  next.trim()
                                    ? `${EXTERNAL_ETRANSFER_PREFIX}${next.trim()}`
                                    : EXTERNAL_ETRANSFER_FALLBACK,
                                  { shouldValidate: true }
                                );
                              }}
                            />
                            <p className="text-[11px] text-muted-foreground">
                              Treats this like an outgoing bill payment from your Source Account — no destination balance is tallied.
                            </p>
                          </div>
                        )}

                        <Separator className="my-4" />
                        
                        <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
                            <div>
                              <Label className="text-sm font-semibold">Transfer Splits (Sub-items)</Label>
                              <p className="text-[11px] text-muted-foreground">
                                Link portions of this transfer to Monthly Budget categories (e.g., Mortgage, Utilities).
                              </p>
                            </div>
                            {hasExpenseSplits && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="h-7 text-[11px] px-2"
                                onClick={handlePullLatestBudgetAmounts}
                              >
                                <RefreshCw className="mr-1 h-3 w-3" />
                                Pull Budget Amounts
                              </Button>
                            )}
                        </div>

                        {fields.length > 0 && (
                            <div className="space-y-3">
                                {fields.map((fieldItem, index) => {
                                    const currentSplit = watchedSplits[index];
                                    if (!currentSplit) return null;
                                    const breakdownOptions = getBreakdownOptions(currentSplit.categoryId || '');
                                    
                                    return (
                                        <Card key={fieldItem.id} className="bg-secondary/30 border">
                                            <CardHeader className="p-2 flex flex-row items-center justify-between space-y-0">
                                                <CardTitle className="text-xs font-semibold text-primary">{currentSplit.type === 'expense' ? 'Budget Category Split' : 'Account Transfer Split'}</CardTitle>
                                                <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:bg-destructive/10" onClick={() => remove(index)}>
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </Button>
                                            </CardHeader>
                                            <CardContent className="p-2 pt-0 grid gap-2">
                                                {currentSplit.type === 'expense' && (
                                                    <>
                                                        <FormField control={form.control} name={`splits.${index}.categoryId`} render={({ field }) => (
                                                            <FormItem className="space-y-1 flex flex-col w-full">
                                                                <FormLabel className="text-[10px]">Monthly Budget Category / Sub-item</FormLabel>
                                                                <SplitCategoryPicker
                                                                  value={field.value || ''}
                                                                  budgetItemName={currentSplit.budgetItemName || ''}
                                                                  options={flatSplitCategories}
                                                                  onSelect={(cat) => {
                                                                    field.onChange(cat.id);
                                                                    form.setValue(`splits.${index}.budgetItemName`, cat.isSubItem ? (cat.subItemName || '') : '');
                                                                    const prevAmount = Number(form.getValues(`splits.${index}.amount`)) || 0;
                                                                    if (prevAmount === 0 && cat.budgetedAmount > 0) {
                                                                      const rounded = Math.round(cat.budgetedAmount * 100) / 100;
                                                                      form.setValue(`splits.${index}.amount`, rounded, { shouldValidate: true });
                                                                      // Auto-sync total amount if total was 0 or matched previous splits sum
                                                                      const allSplits = form.getValues('splits') || [];
                                                                      const prevTotal = Number(form.getValues('amount')) || 0;
                                                                      const oldSum = allSplits.reduce((s, item, i) => s + (i === index ? 0 : (Number(item?.amount) || 0)), 0);
                                                                      if (prevTotal === 0 || Math.abs(prevTotal - oldSum) < 0.01) {
                                                                        form.setValue('amount', Math.round((oldSum + rounded) * 100) / 100, { shouldValidate: true });
                                                                      }
                                                                    }
                                                                  }}
                                                                />
                                                                <FormMessage />
                                                            </FormItem>
                                                        )}/>
                                                        {breakdownOptions.length > 0 && (
                                                            <FormField control={form.control} name={`splits.${index}.budgetItemName`} render={({ field }) => (
                                                                <FormItem className="space-y-1">
                                                                    <FormLabel className="text-[10px]">Budget Sub-item</FormLabel>
                                                                    <Select
                                                                      onValueChange={(val) => {
                                                                        field.onChange(val);
                                                                        const opt = breakdownOptions.find((b: any) => b.name === val);
                                                                        const prevAmount = Number(form.getValues(`splits.${index}.amount`)) || 0;
                                                                        if (opt && Number(opt.amount) > 0 && prevAmount === 0) {
                                                                          form.setValue(`splits.${index}.amount`, Math.round(Number(opt.amount) * 100) / 100);
                                                                        }
                                                                      }}
                                                                      value={field.value || ''}
                                                                    >
                                                                        <FormControl>
                                                                            <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select a sub-item" /></SelectTrigger>
                                                                        </FormControl>
                                                                        <SelectContent>
                                                                            {breakdownOptions.map((opt: any) => (
                                                                                <SelectItem key={opt.name} value={opt.name}>
                                                                                  {opt.name} ({formatCurrency(Number(opt.amount) || 0)})
                                                                                </SelectItem>
                                                                            ))}
                                                                        </SelectContent>
                                                                    </Select>
                                                                    <FormMessage />
                                                                </FormItem>
                                                            )}/>
                                                        )}
                                                    </>
                                                )}

                                                {currentSplit.type === 'transfer' && (
                                                    <FormField control={form.control} name={`splits.${index}.destinationAccountId`} render={({ field }) => (
                                                        <FormItem className="space-y-1">
                                                            <FormLabel className="text-[10px]">Destination Account</FormLabel>
                                                            <Select onValueChange={field.onChange} value={field.value || ''}>
                                                                <FormControl>
                                                                    <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select an account" /></SelectTrigger>
                                                                </FormControl>
                                                                <SelectContent>
                                                                    {(() => {
                                                                        const myAccounts = transferees.filter(t => t.type !== 'IOU');
                                                                        const iouAccounts = transferees.filter(t => t.type === 'IOU');
                                                                        return (
                                                                            <>
                                                                                {myAccounts.length > 0 && (
                                                                                    <SelectGroup>
                                                                                        <SelectLabel className="text-[10px] font-bold text-muted-foreground px-2 py-1">My Accounts</SelectLabel>
                                                                                        {myAccounts.map(t => (
                                                                                            <SelectItem key={t.id} value={t.id}>{t.name} ({t.type})</SelectItem>
                                                                                        ))}
                                                                                    </SelectGroup>
                                                                                )}
                                                                                {iouAccounts.length > 0 && (
                                                                                    <SelectGroup>
                                                                                        <SelectLabel className="text-[10px] font-bold text-primary px-2 py-1">People / IOUs</SelectLabel>
                                                                                        {iouAccounts.map(t => (
                                                                                            <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                                                                                        ))}
                                                                                    </SelectGroup>
                                                                                )}
                                                                            </>
                                                                        );
                                                                    })()}
                                                                </SelectContent>
                                                            </Select>
                                                            <FormMessage />
                                                        </FormItem>
                                                    )}/>
                                                )}

                                                <FormField control={form.control} name={`splits.${index}.amount`} render={({ field }) => (
                                                    <FormItem className="space-y-1">
                                                        <FormLabel className="text-[10px]">Amount</FormLabel>
                                                        <FormControl>
                                                            <Input type="number" step="0.01" className="h-8 text-xs" {...field} onChange={e => field.onChange(parseFloat(e.target.value) || 0)} />
                                                        </FormControl>
                                                        <FormMessage />
                                                    </FormItem>
                                                )}/>
                                            </CardContent>
                                        </Card>
                                    );
                                })}
                            </div>
                        )}

                        <div className="flex items-center gap-2 mt-3 justify-end">
                            <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => append({ type: 'expense', amount: 0, categoryId: '', budgetItemName: '' })}>
                                <PlusCircle className="mr-1.5 h-3.5 w-3.5" /> Add Budget Split
                            </Button>
                            <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => append({ type: 'transfer', amount: 0, destinationAccountId: '' })}>
                                <PlusCircle className="mr-1.5 h-3.5 w-3.5" /> Add Transfer Split
                            </Button>
                        </div>

                        {watchedSplits.length > 0 && (() => {
                            const splitsSum = watchedSplits.reduce((sum, s) => sum + (Number(s?.amount) || 0), 0);
                            const remainingAmount = (Number(amount) || 0) - splitsSum;
                            const isMismatch = Math.abs(remainingAmount) > 0.01;
                            return (
                                <div className={cn("flex items-center justify-between gap-2 text-xs font-semibold py-1.5 px-2.5 rounded mt-2 border bg-accent/25", isMismatch ? 'text-destructive border-destructive/30' : 'text-green-600 border-green-500/30')}>
                                    <span>
                                      {isMismatch
                                          ? `Splits total ${formatCurrency(splitsSum)} (${remainingAmount > 0 ? `${formatCurrency(remainingAmount)} left` : `${formatCurrency(Math.abs(remainingAmount))} over`})`
                                          : `All ${watchedSplits.length} splits match total (${formatCurrency(splitsSum)})!`
                                      }
                                    </span>
                                    {isMismatch && splitsSum > 0 && (
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="secondary"
                                        className="h-6 px-2 text-[11px]"
                                        onClick={handleSetTotalFromSplits}
                                      >
                                        Set Total to {formatCurrency(splitsSum)}
                                      </Button>
                                    )}
                                </div>
                            );
                        })()}
                    </>
                    )}

                    {itemType === 'Pre-Authorized Payments' && (
                        <FormField
                            control={form.control}
                            name="budgetCategoryId"
                            render={({ field }) => (
                                <FormItem className="space-y-1 flex flex-col w-full">
                                    <FormLabel>Budget Category (Optional)</FormLabel>
                                    <PaCategoryPicker
                                      value={field.value}
                                      options={flatPaCategories}
                                      onChange={field.onChange}
                                    />
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                    )}

                    <FormField control={form.control} name="date" render={({ field }) => (
                        <FormItem>
                        <FormLabel>Date</FormLabel>
                        <FormControl><Input type="date" {...field} /></FormControl>
                        <FormMessage />
                        </FormItem>
                    )}
                    />
                    <FormField control={form.control} name="frequency" render={({ field }) => (
                        <FormItem>
                        <FormLabel>Frequency</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value} defaultValue={field.value}>
                            <FormControl>
                            <SelectTrigger><SelectValue placeholder="Select frequency" /></SelectTrigger>
                            </FormControl>
                            <SelectContent>
                            <SelectItem value="One-Time">One-Time</SelectItem>
                            <SelectItem value="Weekly">Weekly</SelectItem>
                            <SelectItem value="Bi-Weekly">Bi-Weekly</SelectItem>
                            <SelectItem value="Monthly">Monthly</SelectItem>
                            <SelectItem value="Monthly (Last Day)">Monthly (Last Day)</SelectItem>
                            </SelectContent>
                        </Select>
                        <FormMessage />
                        </FormItem>
                    )}
                    />
                </div>
            </div>
            <DialogFooter className="shrink-0 pt-2 border-t">
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editingItem ? 'Save Changes' : 'Add Item'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>

    <Dialog open={!!pendingUpdate} onOpenChange={(open) => !open && setPendingUpdate(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Update Recurring Item</DialogTitle>
          <DialogDescription>
            This is a recurring budget item. Would you like to update only this specific instance, or the entire recurring series?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex flex-col sm:flex-row gap-2 sm:justify-end mt-4">
          <Button variant="outline" onClick={() => setPendingUpdate(null)}>
            Cancel
          </Button>
          <Button variant="outline" onClick={async () => {
            if (pendingUpdate && editingItem) {
              await updateBudgetItem(editingItem.id, pendingUpdate, 'instance');
              setPendingUpdate(null);
              onOpenChange(false);
              setIsSubmitting(false);
            }
          }}>
            This Instance Only
          </Button>
          <Button variant="default" onClick={async () => {
            if (pendingUpdate && editingItem) {
              await updateBudgetItem(editingItem.id, pendingUpdate, 'pattern');
              setPendingUpdate(null);
              onOpenChange(false);
              setIsSubmitting(false);
            }
          }}>
            Entire Series
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
