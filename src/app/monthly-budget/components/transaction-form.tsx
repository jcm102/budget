'use client';

import { useEffect, useState, useMemo } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useFieldArray } from 'react-hook-form';
import * as z from 'zod';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SelectLabel,
} from '@/components/ui/select';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Trash2,
  Info,
  Loader2,
  Handshake,
  Calculator as CalcIcon,
  Minus,
  Maximize2,
  Receipt,
  X,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRightLeft,
  Split,
  PlusCircle,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { Calculator } from '@/components/calculator';
import type { Transaction, AccountDetails, Category, SavingsItem } from '@/types';
import { useMonthlyBudget } from '../hooks/use-monthly-budget';
import { cn, generateUUID } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useCommonAccounts } from '@/hooks/use-common-accounts';
import { useFirestore } from '@/firebase';
import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
import { format } from 'date-fns';
import { useFloatingCalculator } from '@/hooks/use-floating-calculator';

const SINKING_FUNDS_CATEGORY_ID = 'KbWSJVpQRZBOTmu8HxjI';

type TransactionMode = 'expense' | 'income' | 'transfer';
type CategoryWithChildren = Category & { children: CategoryWithChildren[] };

const splitSchema = z.object({
  id: z.string(),
  type: z.enum(['expense', 'transfer', 'income']),
  amount: z.coerce.number().min(0, 'Amount must be a positive number.'),
  categoryId: z.string().optional(),
  budgetItemName: z.string().optional(),
  destinationAccountId: z.string().optional(),
  sinkingFundId: z.string().optional(),
});

const formSchema = z
  .object({
    txMode: z.enum(['expense', 'income', 'transfer']),
    isSplitMode: z.boolean().default(false),
    description: z.string().optional(),
    payee: z.string().optional(),
    amount: z.coerce.number().min(0.01, 'Amount must be greater than zero.'),
    date: z.string().min(1, 'A date is required.'),
    sourceAccountId: z.string().optional(),
    destinationAccountId: z.string().optional(),
    categoryId: z.string().optional(),
    budgetItemName: z.string().optional(),
    sinkingFundId: z.string().optional(),
    splits: z.array(splitSchema),
    isIOUPayment: z.boolean().optional(),
    paidById: z.string().optional(),
    isOpeningBalance: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    // 1. Source account checks
    if (data.txMode === 'expense') {
      if (data.isIOUPayment) {
        if (!data.paidById) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Select who paid for this IOU expense.',
            path: ['paidById'],
          });
        }
      } else if (!data.sourceAccountId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Select the account paid from.',
          path: ['sourceAccountId'],
        });
      }
    }

    if (data.txMode === 'transfer') {
      if (!data.sourceAccountId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Select a source account.',
          path: ['sourceAccountId'],
        });
      }
      if (!data.isSplitMode) {
        if (!data.destinationAccountId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Select a destination account.',
            path: ['destinationAccountId'],
          });
        } else if (data.sourceAccountId && data.destinationAccountId === data.sourceAccountId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Source and destination accounts must be different.',
            path: ['destinationAccountId'],
          });
        }
      }
    }

    if (data.txMode === 'income') {
      if (!data.destinationAccountId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Select the account receiving this income.',
          path: ['destinationAccountId'],
        });
      }
    }

    // 2. Description / Payee check (optional for transfers & opening balance; required for expense & non-opening income)
    if (data.txMode === 'expense') {
      const hasLabel = (data.payee || '').trim().length >= 2 || (data.description || '').trim().length >= 2;
      if (!hasLabel) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Enter a payee or description (at least 2 characters).',
          path: ['payee'],
        });
      }
    } else if (data.txMode === 'income' && !data.isOpeningBalance) {
      const hasLabel = (data.payee || '').trim().length >= 2 || (data.description || '').trim().length >= 2;
      if (!hasLabel) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Enter a source/payee or description.',
          path: ['payee'],
        });
      }
    }

    // 3. Split validation when in split mode
    if (data.isSplitMode) {
      if (!data.splits || data.splits.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Add at least one split.',
          path: ['splits'],
        });
      } else {
        const totalSplitAmount = data.splits.reduce((sum, s) => sum + Number(s.amount || 0), 0);
        if (Math.abs(totalSplitAmount - data.amount) >= 0.01) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'The sum of the splits must equal the total transaction amount.',
            path: ['splits'],
          });
        }
      }
    }
  });

type FormValues = z.infer<typeof formSchema>;

type TransactionFormProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: AccountDetails[];
  addTransaction: (item: Partial<Omit<Transaction, 'id'>>, isIOUPayment?: boolean) => Promise<void>;
  updateTransaction: (id: string, item: Partial<Omit<Transaction, 'id'>>) => Promise<void>;
  deleteTransaction: (id: string) => void;
  editingTransaction: Transaction | null;
  initialData?: Partial<Transaction> | null;
  month?: string;
  isPage?: boolean;
};

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(val);

export function TransactionForm({
  open,
  onOpenChange,
  accounts,
  addTransaction,
  updateTransaction,
  editingTransaction,
  initialData,
  month,
  isPage = false,
}: TransactionFormProps) {
  const { categories, budgetItems } = useMonthlyBudget(month);
  const { commonAccountIds } = useCommonAccounts();
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [payeesList, setPayeesList] = useState<string[]>([]);
  const [sinkingFunds, setSinkingFunds] = useState<SavingsItem[]>([]);
  const db = useFirestore();

  // Floating calculator integration
  const setIsCalculatorOpen = useFloatingCalculator(state => state.setIsOpen);
  const setIsCalculatorMinimized = useFloatingCalculator(state => state.setIsMinimized);
  const setOnUseCalculatorResult = useFloatingCalculator(state => state.setOnUseResult);

  const handleOpenCalculator = (fieldName: 'amount' | `splits.${number}.amount` = 'amount') => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    setOnUseCalculatorResult((value) => {
      form.setValue(fieldName, parseFloat(value) || 0, { shouldValidate: true });
      setIsCalculatorOpen(false);
    });
    setIsCalculatorOpen(true);
    setIsCalculatorMinimized(false);
  };

  useEffect(() => {
    if (!db) return;
    const q = query(collection(db, 'payees'), orderBy('name', 'asc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map(doc => doc.data().name as string);
        setPayeesList(list);
      },
      (error) => {
        console.error('Failed to load payees in form:', error);
      }
    );
    return () => unsubscribe();
  }, [db]);

  useEffect(() => {
    if (!db) return;
    const q = query(collection(db, 'sinking-funds'), orderBy('name', 'asc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setSinkingFunds(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as SavingsItem)));
      },
      (error) => {
        console.error('Failed to load sinking funds in form:', error);
      }
    );
    return () => unsubscribe();
  }, [db]);

  const getDefaultDate = () => {
    if (month) {
      const currentMonth = format(new Date(), 'yyyy-MM');
      if (month !== currentMonth) {
        return `${month}-01`;
      }
    }
    return format(new Date(), 'yyyy-MM-dd');
  };

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      txMode: 'expense',
      isSplitMode: false,
      description: '',
      payee: '',
      amount: 0,
      date: format(new Date(), 'yyyy-MM-dd'),
      sourceAccountId: '',
      destinationAccountId: '',
      categoryId: '',
      budgetItemName: '',
      sinkingFundId: '',
      splits: [],
      isIOUPayment: false,
      paidById: '',
      isOpeningBalance: false,
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'splits',
  });

  // Group Wealthsimple accounts first, then commonly used, then other accounts
  const { wealthsimpleAccounts, commonAccounts, otherAccounts } = useMemo(() => {
    const wsOrder = [
      'wealthsimple spending',
      'wealthsimple pap/clearing acct.',
      'wealthsimple pap/clearing acct',
      'wealthsimple (cc pap)',
      'wealthsimple sinking funds',
      'wealthsimple general savings',
    ];
    const ws: AccountDetails[] = [];
    const wsIds = new Set<string>();

    accounts.forEach(a => {
      const lower = a.name.trim().toLowerCase();
      if (lower.includes('wealthsimple') && !lower.includes('mastercard')) {
        ws.push(a);
        wsIds.add(a.id);
      }
    });
    ws.sort((a, b) => {
      const ai = wsOrder.indexOf(a.name.trim().toLowerCase());
      const bi = wsOrder.indexOf(b.name.trim().toLowerCase());
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });

    const common = accounts.filter(a => !wsIds.has(a.id) && commonAccountIds.includes(a.id));
    const commonIds = new Set(common.map(a => a.id));
    const other = accounts.filter(a => !wsIds.has(a.id) && !commonIds.has(a.id));
    return { wealthsimpleAccounts: ws, commonAccounts: common, otherAccounts: other };
  }, [accounts, commonAccountIds]);

  const iouAccounts = useMemo(() => accounts.filter(a => a.type === 'IOU'), [accounts]);

  const txMode = form.watch('txMode');
  const isSplitMode = form.watch('isSplitMode');
  const isIOUPayment = form.watch('isIOUPayment');
  const isOpeningBalance = form.watch('isOpeningBalance');
  const totalAmount = form.watch('amount');
  const splitAmounts = form.watch('splits');
  const singleCategoryId = form.watch('categoryId');

  const categoryTree = useMemo(() => {
    const buildTree = (parentId: string | null = null): CategoryWithChildren[] => {
      return categories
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
  }, [categories]);

  const resolveSinkingFundId = (budgetItemName?: string, existingSfId?: string) => {
    if (existingSfId) return existingSfId;
    if (!budgetItemName) return '';
    const matched = sinkingFunds.find(
      sf => sf.name.trim().toLowerCase() === budgetItemName.trim().toLowerCase()
    );
    return matched?.id || '';
  };

  // Populate form on open (editing / initialData / restored draft / fresh)
  useEffect(() => {
    if (!open) return;
    setIsMinimized(false);

    const hydrateFromTransaction = (tx: Partial<Transaction>, isEdit: boolean) => {
      const rawSplits = (tx.splits || []).map(s => ({
        ...s,
        id: s.id || generateUUID(),
        sinkingFundId: resolveSinkingFundId(s.budgetItemName, s.sinkingFundId),
      }));

      const isIOU = Boolean(tx.paidById);
      const isOpening =
        tx.description === 'Opening Balance' && rawSplits.some(s => s.type === 'income');

      // Infer primary mode
      let detectedMode: TransactionMode = 'expense';
      if (isOpening || (rawSplits.length > 0 && rawSplits.every(s => s.type === 'income'))) {
        detectedMode = 'income';
      } else if (rawSplits.length > 0 && rawSplits.every(s => s.type === 'transfer')) {
        detectedMode = 'transfer';
      } else {
        detectedMode = 'expense';
      }

      const singleSplit = rawSplits.length === 1 ? rawSplits[0] : null;
      const needsSplitMode =
        rawSplits.length > 1 ||
        (detectedMode === 'transfer' && Boolean(singleSplit?.categoryId));

      form.reset({
        txMode: detectedMode,
        isSplitMode: needsSplitMode,
        description: tx.description || '',
        payee: tx.payee || (!isEdit && detectedMode !== 'transfer' ? tx.description || '' : ''),
        amount: tx.amount ?? 0,
        date: tx.date ? tx.date.split('T')[0] : getDefaultDate(),
        sourceAccountId: isIOU || detectedMode === 'income' ? '' : tx.sourceAccountId || '',
        destinationAccountId: !needsSplitMode && singleSplit ? singleSplit.destinationAccountId || '' : '',
        categoryId: !needsSplitMode && singleSplit ? singleSplit.categoryId || '' : '',
        budgetItemName: !needsSplitMode && singleSplit ? singleSplit.budgetItemName || '' : '',
        sinkingFundId: !needsSplitMode && singleSplit ? singleSplit.sinkingFundId || '' : '',
        splits: needsSplitMode ? rawSplits : [],
        isIOUPayment: isIOU,
        paidById: isIOU ? tx.paidById || '' : '',
        isOpeningBalance: isOpening,
      });
    };

    if (editingTransaction) {
      hydrateFromTransaction(editingTransaction, true);
    } else if (initialData) {
      hydrateFromTransaction(initialData, false);
    } else {
      let restoredDraft: any = null;
      if (typeof window !== 'undefined') {
        try {
          const raw = sessionStorage.getItem('tasktrack_tx_new_draft');
          if (raw) {
            const parsed = JSON.parse(raw);
            if (
              parsed &&
              ((parsed.amount || 0) > 0 ||
                (parsed.description || '').trim() !== '' ||
                (parsed.payee || '').trim() !== '' ||
                (parsed.splits || []).length > 0)
            ) {
              restoredDraft = parsed;
            }
          }
        } catch (e) {}
      }

      if (restoredDraft) {
        form.reset({
          txMode: restoredDraft.txMode || 'expense',
          isSplitMode: Boolean(restoredDraft.isSplitMode),
          description: restoredDraft.description || '',
          payee: restoredDraft.payee || '',
          amount: restoredDraft.amount || 0,
          date: restoredDraft.date || getDefaultDate(),
          sourceAccountId: restoredDraft.sourceAccountId || '',
          destinationAccountId: restoredDraft.destinationAccountId || '',
          categoryId: restoredDraft.categoryId || '',
          budgetItemName: restoredDraft.budgetItemName || '',
          sinkingFundId: restoredDraft.sinkingFundId || '',
          splits: restoredDraft.splits || [],
          isIOUPayment: Boolean(restoredDraft.isIOUPayment),
          paidById: restoredDraft.paidById || '',
          isOpeningBalance: Boolean(restoredDraft.isOpeningBalance),
        });
      } else {
        form.reset({
          txMode: 'expense',
          isSplitMode: false,
          description: '',
          payee: '',
          amount: 0,
          date: getDefaultDate(),
          sourceAccountId: '',
          destinationAccountId: '',
          categoryId: '',
          budgetItemName: '',
          sinkingFundId: '',
          splits: [],
          isIOUPayment: false,
          paidById: '',
          isOpeningBalance: false,
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingTransaction, initialData, open, month, sinkingFunds]);

  // Auto-save active new transaction draft to sessionStorage
  useEffect(() => {
    if (open && !editingTransaction && !initialData) {
      const subscription = form.watch((value) => {
        if (typeof window !== 'undefined') {
          try {
            sessionStorage.setItem('tasktrack_tx_new_draft', JSON.stringify(value));
          } catch (e) {}
        }
      });
      return () => subscription.unsubscribe();
    }
  }, [open, editingTransaction, initialData, form]);

  const handleModeChange = (nextMode: TransactionMode) => {
    if (nextMode === txMode) return;
    form.setValue('txMode', nextMode);
    form.clearErrors();

    if (nextMode !== 'expense') {
      form.setValue('isIOUPayment', false);
      form.setValue('paidById', '');
    }
    if (nextMode !== 'income') {
      form.setValue('isOpeningBalance', false);
    }
    if (nextMode === 'income') {
      form.setValue('isSplitMode', false);
      form.setValue('splits', []);
      // Move source account into destination if user already picked one
      const prevSource = form.getValues('sourceAccountId');
      const prevDest = form.getValues('destinationAccountId');
      if (!prevDest && prevSource) {
        form.setValue('destinationAccountId', prevSource);
      }
      form.setValue('sourceAccountId', '');
    } else if (nextMode === 'transfer') {
      form.setValue('isSplitMode', false);
      form.setValue('splits', []);
      form.setValue('categoryId', '');
      form.setValue('budgetItemName', '');
      form.setValue('sinkingFundId', '');
    } else if (nextMode === 'expense') {
      form.setValue('destinationAccountId', '');
      if (!form.getValues('isSplitMode')) {
        form.setValue('splits', []);
      }
    }
  };

  const handleToggleSplitMode = (enabled: boolean) => {
    form.setValue('isSplitMode', enabled);
    if (enabled) {
      const existing = form.getValues('splits') || [];
      if (existing.length === 0) {
        const amt = Number(form.getValues('amount')) || 0;
        if (txMode === 'expense') {
          const half = amt > 0 ? Math.round((amt / 2) * 100) / 100 : 0;
          const rest = amt > 0 ? Math.round((amt - half) * 100) / 100 : 0;
          form.setValue('splits', [
            {
              id: generateUUID(),
              type: 'expense',
              amount: half,
              categoryId: form.getValues('categoryId') || '',
              budgetItemName: form.getValues('budgetItemName') || '',
              destinationAccountId: '',
              sinkingFundId: form.getValues('sinkingFundId') || '',
            },
            {
              id: generateUUID(),
              type: 'expense',
              amount: rest,
              categoryId: '',
              budgetItemName: '',
              destinationAccountId: '',
              sinkingFundId: '',
            },
          ]);
        } else if (txMode === 'transfer') {
          form.setValue('splits', [
            {
              id: generateUUID(),
              type: 'transfer',
              amount: amt,
              categoryId: '',
              budgetItemName: '',
              destinationAccountId: form.getValues('destinationAccountId') || '',
              sinkingFundId: '',
            },
          ]);
        }
      }
    } else {
      // Carry first split back into single-mode fields
      const first = (form.getValues('splits') || [])[0];
      if (first) {
        if (first.categoryId) form.setValue('categoryId', first.categoryId);
        if (first.budgetItemName) form.setValue('budgetItemName', first.budgetItemName);
        if (first.sinkingFundId) form.setValue('sinkingFundId', first.sinkingFundId);
        if (first.destinationAccountId) form.setValue('destinationAccountId', first.destinationAccountId);
      }
      form.setValue('splits', []);
    }
  };

  const handleSwapTransferAccounts = () => {
    const from = form.getValues('sourceAccountId') || '';
    const to = form.getValues('destinationAccountId') || '';
    form.setValue('sourceAccountId', to);
    form.setValue('destinationAccountId', from);
  };

  const remainingAmount = useMemo(() => {
    const totalSplit = (splitAmounts || []).reduce((sum, s) => sum + Number(s.amount || 0), 0);
    return Math.round(((Number(totalAmount) || 0) - totalSplit) * 100) / 100;
  }, [totalAmount, splitAmounts]);

  const handleAddSplit = (type: 'expense' | 'transfer' | 'income') => {
    append({
      id: generateUUID(),
      type,
      amount: remainingAmount > 0 ? remainingAmount : 0,
      categoryId: '',
      budgetItemName: '',
      destinationAccountId: '',
      sinkingFundId: '',
    });
  };

  const getBreakdownOptions = (categoryId: string) => {
    if (!categoryId) return [];

    const category = categories.find(c => c.id === categoryId);
    const categoryName = category?.name;
    const isSinkingFundsCategory =
      categoryId === SINKING_FUNDS_CATEGORY_ID || categoryName?.toLowerCase().trim() === 'sinking funds';

    if (isSinkingFundsCategory) {
      return sinkingFunds.map(sf => {
        const balFormatted = new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency: sf.currency || 'CAD',
        }).format(sf.amount || 0);
        const statusLabel = sf.status === 'inactive' ? ' [Inactive]' : '';
        return {
          name: sf.name,
          sinkingFundId: sf.id,
          label: `${sf.name} (Balance: ${balFormatted})${statusLabel}`,
          isSinkingFund: true,
        };
      });
    }

    const relatedCategoryIds = new Set<string>([categoryId]);
    const relatedCategoryNames = new Set<string>();
    if (categoryName) relatedCategoryNames.add(categoryName);

    const childCats = categories.filter(c => c.parentId === categoryId);
    childCats.forEach(child => {
      relatedCategoryIds.add(child.id);
      relatedCategoryNames.add(child.name);
    });

    const optionsMap = new Map<
      string,
      { name: string; label?: string; sinkingFundId?: string; isSinkingFund?: boolean }
    >();

    budgetItems.forEach((b: any) => {
      const matchesId = b.categoryId && relatedCategoryIds.has(b.categoryId);
      const matchesName = b.category && relatedCategoryNames.has(b.category);

      if (matchesId || matchesName) {
        if (Array.isArray(b.breakdown) && b.breakdown.length > 0) {
          b.breakdown.forEach((sub: any) => {
            if (sub && sub.name && sub.name !== 'Default' && !optionsMap.has(sub.name)) {
              optionsMap.set(sub.name, { name: sub.name, label: sub.name });
            }
          });
        }
      }
    });

    childCats.forEach(child => {
      if (!optionsMap.has(child.name)) {
        optionsMap.set(child.name, { name: child.name, label: child.name });
      }
    });

    return Array.from(optionsMap.values());
  };

  const singleBreakdownOptions = useMemo(() => {
    const raw = getBreakdownOptions(singleCategoryId || '');
    const currentItem = form.getValues('budgetItemName');
    if (currentItem && currentItem !== 'Default' && !raw.some(opt => opt.name === currentItem)) {
      return [{ name: currentItem, label: currentItem }, ...raw];
    }
    return raw;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [singleCategoryId, categories, budgetItems, sinkingFunds]);

  async function onSubmit(values: FormValues) {
    setIsSubmitting(true);

    let finalSplits: any[] = [];
    let finalDescription = (values.description || '').trim();
    let finalPayee = (values.payee || '').trim();

    if (values.txMode === 'transfer') {
      const fromAccName = accounts.find(a => a.id === values.sourceAccountId)?.name;
      const toAccName = accounts.find(a => a.id === values.destinationAccountId)?.name;
      if (!finalDescription) {
        finalDescription =
          fromAccName && toAccName
            ? `Transfer: ${fromAccName} → ${toAccName}`
            : toAccName
              ? `Transfer to ${toAccName}`
              : 'Transfer';
      }
      if (values.isSplitMode) {
        finalSplits = values.splits.map(s => {
          const sfId = s.type === 'expense' ? resolveSinkingFundId(s.budgetItemName, s.sinkingFundId) : '';
          return {
            id: s.id || generateUUID(),
            type: s.type,
            amount: Number(s.amount),
            ...(s.categoryId ? { categoryId: s.categoryId } : {}),
            ...(s.budgetItemName ? { budgetItemName: s.budgetItemName } : {}),
            ...(s.type !== 'expense' && s.destinationAccountId
              ? { destinationAccountId: s.destinationAccountId }
              : {}),
            ...(sfId ? { sinkingFundId: sfId } : {}),
          };
        });
      } else {
        finalSplits = [
          {
            id: generateUUID(),
            type: 'transfer' as const,
            amount: values.amount,
            destinationAccountId: values.destinationAccountId,
          },
        ];
      }
    } else if (values.txMode === 'income') {
      if (values.isOpeningBalance) {
        finalDescription = 'Opening Balance';
        finalPayee = '';
      } else if (!finalDescription) {
        finalDescription = finalPayee || 'Income';
      }
      finalSplits = [
        {
          id: generateUUID(),
          type: 'income' as const,
          amount: values.amount,
          destinationAccountId: values.destinationAccountId,
          ...(values.categoryId && !values.isOpeningBalance ? { categoryId: values.categoryId } : {}),
        },
      ];
    } else {
      // Expense
      if (!finalDescription) {
        finalDescription = finalPayee || 'Expense';
      }
      if (values.isSplitMode) {
        finalSplits = values.splits.map(s => {
          const sfId = s.type === 'expense' ? resolveSinkingFundId(s.budgetItemName, s.sinkingFundId) : '';
          return {
            id: s.id || generateUUID(),
            type: s.type,
            amount: Number(s.amount),
            ...(s.categoryId ? { categoryId: s.categoryId } : {}),
            ...(s.budgetItemName ? { budgetItemName: s.budgetItemName } : {}),
            ...(s.type !== 'expense' && s.destinationAccountId
              ? { destinationAccountId: s.destinationAccountId }
              : {}),
            ...(sfId ? { sinkingFundId: sfId } : {}),
          };
        });
      } else {
        const sfId = resolveSinkingFundId(values.budgetItemName, values.sinkingFundId);
        finalSplits = [
          {
            id: generateUUID(),
            type: 'expense' as const,
            amount: values.amount,
            ...(values.categoryId ? { categoryId: values.categoryId } : {}),
            ...(values.budgetItemName ? { budgetItemName: values.budgetItemName } : {}),
            ...(sfId ? { sinkingFundId: sfId } : {}),
          },
        ];
      }
    }

    const submissionData = {
      description: finalDescription,
      payee: finalPayee || undefined,
      amount: values.amount,
      date: values.date,
      sourceAccountId:
        values.txMode === 'income' || (values.txMode === 'expense' && values.isIOUPayment)
          ? undefined
          : values.sourceAccountId,
      paidById: values.txMode === 'expense' && values.isIOUPayment ? values.paidById : undefined,
      splits: finalSplits,
    };

    try {
      if (editingTransaction) {
        await updateTransaction(editingTransaction.id, submissionData);
      } else {
        await addTransaction(submissionData, values.txMode === 'expense' && values.isIOUPayment);
      }
      if (typeof window !== 'undefined') {
        try {
          sessionStorage.removeItem('tasktrack_tx_new_draft');
        } catch (e) {}
      }
      setIsMinimized(false);
      toast({ title: 'Success', description: 'Transaction saved.' });
      onOpenChange(false);
    } catch (error) {
      toast({ title: 'Error', description: 'Failed to save transaction.', variant: 'destructive' });
    } finally {
      setIsSubmitting(false);
    }
  }

  const isFormDirty = () => {
    const values = form.getValues();
    const hasDesc = (values.description || '').trim().length > 0;
    const hasPayee = (values.payee || '').trim().length > 0;
    const hasAmount = (values.amount || 0) > 0;
    const hasSplits = (values.splits || []).some(s => (s.amount || 0) > 0 || (s.categoryId || '') !== '');
    return hasDesc || hasPayee || hasAmount || hasSplits;
  };

  const handleRequestClose = () => {
    if (isFormDirty()) {
      setShowDiscardConfirm(true);
    } else {
      handleConfirmDiscard();
    }
  };

  const handleConfirmDiscard = () => {
    setShowDiscardConfirm(false);
    setIsMinimized(false);
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem('tasktrack_tx_new_draft');
      } catch (e) {}
    }
    form.reset({
      txMode: 'expense',
      isSplitMode: false,
      description: '',
      payee: '',
      amount: 0,
      date: getDefaultDate(),
      sourceAccountId: '',
      destinationAccountId: '',
      categoryId: '',
      budgetItemName: '',
      sinkingFundId: '',
      splits: [],
      isIOUPayment: false,
      paidById: '',
      isOpeningBalance: false,
    });
    onOpenChange(false);
  };

  const handleUseCalculatorResult = (index: number) => (result: string) => {
    form.setValue(`splits.${index}.amount`, parseFloat(result) || 0, { shouldValidate: true });
  };

  const renderCategoryOptions = (nodes: CategoryWithChildren[], level = 0): JSX.Element[] => {
    let options: JSX.Element[] = [];
    nodes.forEach(node => {
      options.push(
        <SelectItem
          key={node.id}
          value={node.id}
          className={level === 0 && node.children.length > 0 ? 'font-semibold' : undefined}
          style={{ paddingLeft: `${0.75 + level * 1.25}rem` }}
        >
          {node.name}
        </SelectItem>
      );
      if (node.children.length > 0) {
        options = options.concat(renderCategoryOptions(node.children, level + 1));
      }
    });
    return options;
  };

  const renderAccountOptions = (excludeAccountId?: string) => {
    const filterList = (list: AccountDetails[]) =>
      excludeAccountId ? list.filter(a => a.id !== excludeAccountId) : list;
    const ws = filterList(wealthsimpleAccounts);
    const common = filterList(commonAccounts);
    const other = filterList(otherAccounts);

    return (
      <>
        {ws.length > 0 && (
          <SelectGroup>
            <SelectLabel>Wealthsimple</SelectLabel>
            {ws.map(acc => (
              <SelectItem key={acc.id} value={acc.id}>
                {acc.name} ({formatCurrency(acc.balance || 0)})
              </SelectItem>
            ))}
          </SelectGroup>
        )}
        {common.length > 0 && (
          <SelectGroup>
            <SelectLabel>Commonly Used</SelectLabel>
            {common.map(acc => (
              <SelectItem key={acc.id} value={acc.id}>
                {acc.name} ({formatCurrency(acc.balance || 0)})
              </SelectItem>
            ))}
          </SelectGroup>
        )}
        {other.length > 0 && (
          <SelectGroup>
            <SelectLabel>Other Accounts</SelectLabel>
            {other.map(acc => (
              <SelectItem key={acc.id} value={acc.id}>
                {acc.name} ({formatCurrency(acc.balance || 0)})
              </SelectItem>
            ))}
          </SelectGroup>
        )}
      </>
    );
  };

  const modeTabs: { id: TransactionMode; label: string; icon: typeof ArrowUpRight; activeClass: string }[] = [
    {
      id: 'expense',
      label: 'Expense',
      icon: ArrowUpRight,
      activeClass: 'bg-rose-500 text-white shadow-sm',
    },
    {
      id: 'income',
      label: 'Income',
      icon: ArrowDownLeft,
      activeClass: 'bg-emerald-600 text-white shadow-sm',
    },
    {
      id: 'transfer',
      label: 'Transfer',
      icon: ArrowRightLeft,
      activeClass: 'bg-blue-600 text-white shadow-sm',
    },
  ];

  const submitLabel = editingTransaction
    ? 'Save Changes'
    : txMode === 'transfer'
      ? 'Save Transfer'
      : txMode === 'income'
        ? isOpeningBalance
          ? 'Save Opening Balance'
          : 'Save Income'
        : isSplitMode
          ? 'Save Split Expense'
          : 'Save Expense';

  const formContent = (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col flex-1 min-h-0 gap-4">
        {/* Top Segmented Transaction Type Selector */}
        <div
          className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-secondary/70 border border-border/70 shrink-0"
          role="tablist"
          aria-label="Transaction type"
        >
          {modeTabs.map(tab => {
            const Icon = tab.icon;
            const isActive = txMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleModeChange(tab.id)}
                className={cn(
                  'h-10 rounded-lg text-sm font-semibold flex items-center justify-center gap-1.5 transition-all',
                  isActive
                    ? tab.activeClass
                    : 'text-muted-foreground hover:text-foreground hover:bg-background/50'
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <ScrollArea className={cn(isPage ? 'flex-grow' : 'max-h-[60vh] pr-3')}>
          <div className="space-y-4 pb-2">
            {/* ==================== TRANSFER MODE ==================== */}
            {txMode === 'transfer' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2 items-end">
                  <FormField
                    control={form.control}
                    name="sourceAccountId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>From Account</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value || ''}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Source account" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>{renderAccountOptions()}</SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {!isSplitMode && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={handleSwapTransferAccounts}
                      title="Swap source and destination"
                      aria-label="Swap source and destination accounts"
                      className="h-10 w-10 text-muted-foreground hover:text-foreground hidden sm:inline-flex"
                    >
                      <ArrowRightLeft className="h-4 w-4" />
                    </Button>
                  )}

                  {!isSplitMode ? (
                    <FormField
                      control={form.control}
                      name="destinationAccountId"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>To Account</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value || ''}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Destination account" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {renderAccountOptions(form.watch('sourceAccountId'))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  ) : (
                    <div className="text-xs text-muted-foreground pb-2.5">
                      Destinations set per split below
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="amount"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Amount</FormLabel>
                        <div className="relative flex rounded-md shadow-xs w-full">
                          <FormControl>
                            <Input type="number" step="0.01" placeholder="0.00" {...field} className="pr-10" />
                          </FormControl>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Open calculator"
                            onClick={() => handleOpenCalculator('amount')}
                            className="absolute right-1 top-1 h-8 w-8 text-muted-foreground hover:text-primary hover:bg-transparent"
                          >
                            <CalcIcon className="h-4 w-4" />
                          </Button>
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="date"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Date</FormLabel>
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
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Note / Description{' '}
                        <span className="text-xs font-normal text-muted-foreground">(Optional)</span>
                      </FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Auto-fills From → To if left blank"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="flex items-center justify-between rounded-lg border p-3 bg-secondary/25">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <Split className="h-4 w-4 text-muted-foreground" />
                      <span>Split / Link Transfer to Budget Categories</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Optional — turn on only if splitting across multiple accounts or budget categories.
                    </p>
                  </div>
                  <Switch checked={isSplitMode} onCheckedChange={handleToggleSplitMode} />
                </div>
              </>
            )}

            {/* ==================== INCOME MODE ==================== */}
            {txMode === 'income' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="destinationAccountId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Deposit To Account</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value || ''}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select account" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>{renderAccountOptions()}</SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="date"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Date</FormLabel>
                        <FormControl>
                          <Input type="date" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="amount"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Amount</FormLabel>
                        <div className="relative flex rounded-md shadow-xs w-full">
                          <FormControl>
                            <Input type="number" step="0.01" placeholder="0.00" {...field} className="pr-10" />
                          </FormControl>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Open calculator"
                            onClick={() => handleOpenCalculator('amount')}
                            className="absolute right-1 top-1 h-8 w-8 text-muted-foreground hover:text-primary hover:bg-transparent"
                          >
                            <CalcIcon className="h-4 w-4" />
                          </Button>
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {!isOpeningBalance && (
                    <FormField
                      control={form.control}
                      name="payee"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Source / Payee</FormLabel>
                          <FormControl>
                            <>
                              <Input
                                list="payees-list"
                                placeholder="e.g., Employer, Refund..."
                                {...field}
                              />
                              <datalist id="payees-list">
                                {payeesList.map(p => (
                                  <option key={p} value={p} />
                                ))}
                              </datalist>
                            </>
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                </div>

                {!isOpeningBalance && (
                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          Description{' '}
                          <span className="text-xs font-normal text-muted-foreground">(Optional)</span>
                        </FormLabel>
                        <FormControl>
                          <Input placeholder="Uses Source / Payee if left blank" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                <FormField
                  control={form.control}
                  name="isOpeningBalance"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 bg-secondary/25">
                      <div className="space-y-0.5">
                        <FormLabel className="flex items-center gap-2 text-sm">
                          <Info className="h-4 w-4 text-muted-foreground" />
                          <span>Opening Balance</span>
                        </FormLabel>
                        <p className="text-xs text-muted-foreground">
                          Use this to set a starting balance on an account.
                        </p>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={(checked) => {
                            field.onChange(checked);
                            if (checked) {
                              form.setValue('description', 'Opening Balance');
                              form.setValue('payee', '');
                            } else {
                              form.setValue('description', '');
                            }
                          }}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </>
            )}

            {/* ==================== EXPENSE MODE ==================== */}
            {txMode === 'expense' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="amount"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{isSplitMode ? 'Total Amount' : 'Amount'}</FormLabel>
                        <div className="relative flex rounded-md shadow-xs w-full">
                          <FormControl>
                            <Input type="number" step="0.01" placeholder="0.00" {...field} className="pr-10" />
                          </FormControl>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Open calculator"
                            onClick={() => handleOpenCalculator('amount')}
                            className="absolute right-1 top-1 h-8 w-8 text-muted-foreground hover:text-primary hover:bg-transparent"
                          >
                            <CalcIcon className="h-4 w-4" />
                          </Button>
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="date"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Date</FormLabel>
                        <FormControl>
                          <Input type="date" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {isIOUPayment ? (
                    <FormField
                      control={form.control}
                      name="paidById"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Paid By (IOU)</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value || ''}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select who paid" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {iouAccounts.map(acc => (
                                <SelectItem key={acc.id} value={acc.id}>
                                  {acc.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  ) : (
                    <FormField
                      control={form.control}
                      name="sourceAccountId"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Paid From Account</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value || ''}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select account" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>{renderAccountOptions()}</SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}

                  <FormField
                    control={form.control}
                    name="payee"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Payee</FormLabel>
                        <FormControl>
                          <>
                            <Input
                              list="payees-list"
                              placeholder="e.g., Grocery Store, Tim Hortons..."
                              {...field}
                            />
                            <datalist id="payees-list">
                              {payeesList.map(p => (
                                <option key={p} value={p} />
                              ))}
                            </datalist>
                          </>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {/* Single-expense Category + Budget Item directly inline */}
                {!isSplitMode && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="categoryId"
                      render={({ field }) => (
                        <FormItem className={singleBreakdownOptions.length === 0 ? 'sm:col-span-2' : undefined}>
                          <FormLabel>Category</FormLabel>
                          <Select
                            onValueChange={(val) => {
                              field.onChange(val);
                              form.setValue('budgetItemName', '');
                              form.setValue('sinkingFundId', '');
                            }}
                            value={field.value || ''}
                          >
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select a category" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {categoryTree.map(node => (
                                <SelectGroup key={node.id}>
                                  {renderCategoryOptions([node], 0)}
                                </SelectGroup>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    {singleBreakdownOptions.length > 0 && (
                      <FormField
                        control={form.control}
                        name="budgetItemName"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Budget Item / Sinking Fund</FormLabel>
                            <Select
                              onValueChange={(val) => {
                                field.onChange(val);
                                const selectedOpt = singleBreakdownOptions.find(opt => opt.name === val);
                                form.setValue(
                                  'sinkingFundId',
                                  selectedOpt?.sinkingFundId || resolveSinkingFundId(val)
                                );
                              }}
                              value={field.value || ''}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Select specific item" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {singleBreakdownOptions.map(opt => (
                                  <SelectItem
                                    key={opt.sinkingFundId ? `sf-${opt.sinkingFundId}` : opt.name}
                                    value={opt.name}
                                  >
                                    {opt.label || opt.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    )}
                  </div>
                )}

                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Notes / Description{' '}
                        <span className="text-xs font-normal text-muted-foreground">(Optional — defaults to Payee)</span>
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="Optional extra details..." {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Compact Expense Switches: Split + Paid by IOU */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex items-center justify-between rounded-lg border p-3 bg-secondary/25">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <Split className="h-4 w-4 text-muted-foreground" />
                      <span>Split Transaction</span>
                    </div>
                    <Switch checked={isSplitMode} onCheckedChange={handleToggleSplitMode} />
                  </div>

                  <FormField
                    control={form.control}
                    name="isIOUPayment"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 bg-secondary/25 space-y-0">
                        <FormLabel className="flex items-center gap-1.5 text-sm font-medium cursor-pointer">
                          <Handshake className="h-4 w-4 text-muted-foreground" />
                          <span>Paid by IOU</span>
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                aria-label="Splitwise and IOU guide"
                                className="h-5 w-5 p-0 hover:bg-transparent text-muted-foreground hover:text-primary"
                              >
                                <Info className="h-3.5 w-3.5" />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-80" side="top" align="end">
                              <h4 className="font-semibold leading-none mb-2 text-primary">
                                Splitwise / IOU Guide
                              </h4>
                              <div className="text-xs text-muted-foreground space-y-2">
                                <div>
                                  <h5 className="font-semibold text-foreground">
                                    If You Paid (Partner owes half):
                                  </h5>
                                  <p className="pl-1">1. Keep this switch <b>OFF</b>.</p>
                                  <p className="pl-1">2. Select your account &amp; enter the <b>full amount</b>.</p>
                                  <p className="pl-1">3. Turn on <b>Split Transaction</b>:</p>
                                  <p className="pl-2">• <b>Expense:</b> Your half (e.g. Groceries).</p>
                                  <p className="pl-2">• <b>Transfer:</b> Partner&apos;s half (Destination: <b>Splitwise</b>).</p>
                                </div>
                                <div className="pt-1 border-t">
                                  <h5 className="font-semibold text-foreground">
                                    If Partner Paid (You owe half):
                                  </h5>
                                  <p className="pl-1">1. Turn this switch <b>ON</b>.</p>
                                  <p className="pl-1">2. Set &quot;Paid By&quot; to <b>Splitwise</b>.</p>
                                  <p className="pl-1">3. Enter <b>your half</b> &amp; pick the category.</p>
                                </div>
                              </div>
                            </PopoverContent>
                          </Popover>
                        </FormLabel>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={(checked) => {
                              field.onChange(checked);
                              if (checked && iouAccounts.length > 0 && !form.getValues('paidById')) {
                                form.setValue('paidById', iouAccounts[0].id);
                              }
                            }}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </div>
              </>
            )}

            {/* ==================== SHARED SPLIT EDITOR (when isSplitMode is ON) ==================== */}
            {isSplitMode && (txMode === 'expense' || txMode === 'transfer') && (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">Splits</h4>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => handleAddSplit('expense')}
                    >
                      <PlusCircle className="mr-1.5 h-3.5 w-3.5" /> Expense Split
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => handleAddSplit('transfer')}
                    >
                      <PlusCircle className="mr-1.5 h-3.5 w-3.5" /> Transfer Split
                    </Button>
                  </div>
                </div>

                {/* Live split reconciliation bar */}
                <div
                  className={cn(
                    'flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold',
                    Math.abs(remainingAmount) < 0.01 && Number(totalAmount) > 0
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                      : remainingAmount < 0
                        ? 'bg-destructive/10 border-destructive/30 text-destructive'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-400'
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    {Math.abs(remainingAmount) < 0.01 && Number(totalAmount) > 0 ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Splits match total ({formatCurrency(Number(totalAmount))})
                      </>
                    ) : remainingAmount > 0 ? (
                      <>
                        <AlertCircle className="h-3.5 w-3.5" /> Left to assign: {formatCurrency(remainingAmount)}
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-3.5 w-3.5" /> Over total by {formatCurrency(Math.abs(remainingAmount))}
                      </>
                    )}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {fields.map((fieldItem, index) => {
                    const split = form.watch(`splits.${index}`);
                    if (!split) return null;
                    const rawBreakdownOptions = getBreakdownOptions(split.categoryId || '');
                    const currentBudgetItemName = form.watch(`splits.${index}.budgetItemName`);
                    const breakdownOptions = [...rawBreakdownOptions];
                    if (
                      currentBudgetItemName &&
                      currentBudgetItemName !== 'Default' &&
                      !breakdownOptions.some(opt => opt.name === currentBudgetItemName)
                    ) {
                      breakdownOptions.unshift({ name: currentBudgetItemName, label: currentBudgetItemName });
                    }

                    return (
                      <Card key={fieldItem.id} className="bg-secondary/35">
                        <CardHeader className="p-2.5 flex flex-row items-center justify-between space-y-0">
                          <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Split {index + 1} · {split.type === 'expense' ? 'Expense' : 'Transfer'}
                          </CardTitle>
                          <div className="flex items-center gap-1">
                            <Popover>
                              <PopoverTrigger asChild>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-muted-foreground"
                                  title="Inline calculator"
                                >
                                  <CalcIcon className="h-3.5 w-3.5" />
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-[340px] p-0" align="end">
                                <Calculator onUseResult={handleUseCalculatorResult(index)} />
                              </PopoverContent>
                            </Popover>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-destructive hover:bg-destructive/10"
                              onClick={() => remove(index)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </CardHeader>
                        <CardContent className="p-2.5 pt-0 grid gap-2.5">
                          <FormField
                            control={form.control}
                            name={`splits.${index}.amount`}
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-xs">Amount</FormLabel>
                                <div className="relative flex rounded-md shadow-xs w-full">
                                  <FormControl>
                                    <Input type="number" step="0.01" {...field} className="h-9 pr-9 text-sm" />
                                  </FormControl>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => handleOpenCalculator(`splits.${index}.amount` as const)}
                                    className="absolute right-0.5 top-0.5 h-8 w-8 text-muted-foreground hover:text-primary hover:bg-transparent"
                                  >
                                    <CalcIcon className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          {split.type === 'expense' ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <FormField
                                control={form.control}
                                name={`splits.${index}.categoryId`}
                                render={({ field }) => (
                                  <FormItem className={breakdownOptions.length === 0 ? 'sm:col-span-2' : undefined}>
                                    <FormLabel className="text-xs">Category</FormLabel>
                                    <Select
                                      onValueChange={(val) => {
                                        field.onChange(val);
                                        form.setValue(`splits.${index}.budgetItemName`, '');
                                        form.setValue(`splits.${index}.sinkingFundId`, '');
                                      }}
                                      value={field.value || ''}
                                    >
                                      <FormControl>
                                        <SelectTrigger className="h-9 text-xs">
                                          <SelectValue placeholder="Select a category" />
                                        </SelectTrigger>
                                      </FormControl>
                                      <SelectContent>
                                        {categoryTree.map(node => (
                                          <SelectGroup key={node.id}>
                                            {renderCategoryOptions([node], 0)}
                                          </SelectGroup>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                    <FormMessage />
                                  </FormItem>
                                )}
                              />

                              {breakdownOptions.length > 0 && (
                                <FormField
                                  control={form.control}
                                  name={`splits.${index}.budgetItemName`}
                                  render={({ field }) => (
                                    <FormItem>
                                      <FormLabel className="text-xs">Budget Item / Sinking Fund</FormLabel>
                                      <Select
                                        onValueChange={(val) => {
                                          field.onChange(val);
                                          const selectedOpt = breakdownOptions.find((opt: any) => opt.name === val);
                                          form.setValue(
                                            `splits.${index}.sinkingFundId`,
                                            selectedOpt?.sinkingFundId || resolveSinkingFundId(val)
                                          );
                                        }}
                                        value={field.value || ''}
                                      >
                                        <FormControl>
                                          <SelectTrigger className="h-9 text-xs">
                                            <SelectValue placeholder="Select specific item" />
                                          </SelectTrigger>
                                        </FormControl>
                                        <SelectContent>
                                          {breakdownOptions.map((opt: any) => (
                                            <SelectItem
                                              key={opt.sinkingFundId ? `sf-${opt.sinkingFundId}` : opt.name}
                                              value={opt.name}
                                            >
                                              {opt.label || opt.name}
                                            </SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                      <FormMessage />
                                    </FormItem>
                                  )}
                                />
                              )}
                            </div>
                          ) : (
                            <FormField
                              control={form.control}
                              name={`splits.${index}.destinationAccountId`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel className="text-xs">Destination Account</FormLabel>
                                  <Select onValueChange={field.onChange} value={field.value || ''}>
                                    <FormControl>
                                      <SelectTrigger className="h-9 text-xs">
                                        <SelectValue placeholder="Select destination account" />
                                      </SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                      {renderAccountOptions(form.watch('sourceAccountId'))}
                                    </SelectContent>
                                  </Select>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
                {form.formState.errors.splits?.message && (
                  <p className="text-xs font-medium text-destructive">
                    {form.formState.errors.splits.message}
                  </p>
                )}
              </div>
            )}
          </div>
        </ScrollArea>

        <DialogFooter className={cn('shrink-0 pt-2 border-t', isPage && 'mt-auto')}>
          <Button type="submit" disabled={isSubmitting} className="w-full sm:w-auto">
            {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {submitLabel}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );

  if (isPage) return formContent;

  return (
    <>
      <Dialog
        open={open && !isMinimized}
        onOpenChange={(newOpen) => {
          if (!newOpen) {
            handleRequestClose();
          } else {
            onOpenChange(true);
          }
        }}
      >
        <DialogContent
          className="sm:max-w-xl max-h-[90vh] flex flex-col overflow-hidden"
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            e.preventDefault();
            handleRequestClose();
          }}
        >
          <button
            type="button"
            className="absolute right-10 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none"
            onClick={() => {
              setIsMinimized(true);
            }}
            title="Minimize Form"
          >
            <Minus className="h-4 w-4" />
            <span className="sr-only">Minimize</span>
          </button>
          <DialogHeader className="pr-16 shrink-0">
            <DialogTitle>{editingTransaction ? 'Edit Transaction' : 'Add Transaction'}</DialogTitle>
            <DialogDescription>
              Choose the transaction type first — only the relevant fields will be shown.
            </DialogDescription>
          </DialogHeader>
          {formContent}
        </DialogContent>
      </Dialog>

      {/* Minimized floating widget */}
      {open && isMinimized && (
        <div
          className="fixed bottom-20 right-6 sm:bottom-6 sm:right-24 z-[9990] flex items-center gap-2.5 bg-background/95 backdrop-blur-md border border-primary/40 shadow-2xl rounded-full pl-4 pr-2.5 py-2 text-sm font-medium animate-in fade-in slide-in-from-bottom-4 duration-200 hover:border-primary transition-all cursor-pointer select-none group"
          onClick={() => setIsMinimized(false)}
        >
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-primary"></span>
            </span>
            <Receipt className="h-4 w-4 text-primary" />
            <span className="text-foreground font-medium max-w-[150px] sm:max-w-[220px] truncate">
              {form.watch('payee') || form.watch('description') || (editingTransaction ? 'Editing Transaction' : `New ${txMode}`)}
            </span>
            <span className="font-semibold text-primary ml-1">
              {formatCurrency(form.watch('amount') || 0)}
            </span>
          </div>
          <div className="flex items-center gap-1 ml-1 border-l pl-2 border-border">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-7 w-7 rounded-full text-muted-foreground hover:text-primary hover:bg-primary/10"
              onClick={(e) => {
                e.stopPropagation();
                setIsMinimized(false);
              }}
              title="Maximize Transaction Form"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-7 w-7 rounded-full text-muted-foreground hover:text-destructive hover:bg-destructive/10"
              onClick={(e) => {
                e.stopPropagation();
                handleRequestClose();
              }}
              title="Close / Discard"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}

      {/* Discard Confirmation Dialog */}
      <AlertDialog open={showDiscardConfirm} onOpenChange={setShowDiscardConfirm}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-amber-600">
              <AlertTriangle className="h-5 w-5" />
              Unsaved Transaction
            </AlertDialogTitle>
            <AlertDialogDescription>
              You have entered transaction details that haven&apos;t been saved yet. You can minimize this form to keep your changes while you browse, or discard them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel onClick={() => setShowDiscardConfirm(false)}>
              Keep Editing
            </AlertDialogCancel>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setShowDiscardConfirm(false);
                setIsMinimized(true);
              }}
            >
              <Minus className="mr-1.5 h-4 w-4" />
              Minimize
            </Button>
            <AlertDialogAction
              onClick={handleConfirmDiscard}
              className={cn(buttonVariants({ variant: 'destructive' }))}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
