'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { format, startOfMonth, endOfMonth, addMonths, subMonths } from 'date-fns';
import { useAuth, useFirestore } from '@/firebase';
import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import useEmblaCarousel from 'embla-carousel-react';
import {
  Calculator as CalcIcon,
  PlusCircle,
  ArrowRightLeft,
  ArrowUpRight,
  ArrowDownLeft,
  Loader2,
  Check,
  Monitor,
  LogOut,
  Handshake,
  Info,
  Split,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Wallet,
  CreditCard,
  PiggyBank,
  Sparkles,
  Building2,
  Receipt,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Calendar,
  Home,
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { cn, generateUUID } from '@/lib/utils';
import { useTransactionLedger } from '@/app/transactions/hooks/use-transaction-ledger';
import { useFloatingCalculator } from '@/hooks/use-floating-calculator';
import { useMonthlyBudget } from '@/app/monthly-budget/hooks/use-monthly-budget';
import type { AccountDetails, SavingsItem, Transaction } from '@/types';

const SINKING_FUNDS_CATEGORY_ID = 'KbWSJVpQRZBOTmu8HxjI';

const WEALTHSIMPLE_ACCOUNT_ORDER = [
  'Wealthsimple Spending',
  'Splitwise',
  'Wealthsimple PAP/Clearing Acct.',
  'Wealthsimple (CC PAP)',
  'Wealthsimple Sinking Funds',
  'Wealthsimple General Savings',
];

type MobileView = 'home' | 'expense' | 'income' | 'transfer';

interface MobileSplitItem {
  id: string;
  type: 'expense' | 'transfer';
  amount: string;
  categoryId: string;
  budgetItemName: string;
  destinationAccountId: string;
  sinkingFundId?: string;
}

interface CategoryBreakdownOption {
  name: string;
  label?: string;
  sinkingFundId?: string;
  isSinkingFund?: boolean;
}

interface AccountCardTheme {
  shortLabel: string;
  badge: string;
  gradient: string;
  glow: string;
  accentText: string;
  icon: typeof Wallet;
}

function getAccountCardTheme(acc: AccountDetails): AccountCardTheme {
  const n = (acc.name || '').trim().toLowerCase();

  if (acc.type === 'IOU' || n.includes('splitwise')) {
    return {
      shortLabel: 'Splitwise',
      badge: 'IOU · Shared',
      gradient: 'from-emerald-950 via-teal-900 to-slate-950',
      glow: 'bg-teal-300/25',
      accentText: 'text-teal-300',
      icon: Handshake,
    };
  }
  if (n.includes('spending')) {
    return {
      shortLabel: 'Spending',
      badge: 'Everyday Cash',
      gradient: 'from-slate-950 via-emerald-950 to-emerald-900',
      glow: 'bg-emerald-400/20',
      accentText: 'text-emerald-300',
      icon: Wallet,
    };
  }
  if (n.includes('pap/clearing') || n.includes('clearing')) {
    return {
      shortLabel: 'Clearing',
      badge: 'PAP & Bills Hub',
      gradient: 'from-slate-950 via-indigo-950 to-blue-950',
      glow: 'bg-indigo-400/20',
      accentText: 'text-indigo-300',
      icon: Building2,
    };
  }
  if (n.includes('cc pap')) {
    return {
      shortLabel: 'CC PAP',
      badge: 'Auto-Pay Card',
      gradient: 'from-zinc-950 via-violet-950 to-slate-900',
      glow: 'bg-violet-400/20',
      accentText: 'text-violet-300',
      icon: CreditCard,
    };
  }
  if (n.includes('sinking')) {
    return {
      shortLabel: 'Sinking',
      badge: 'Sinking Funds',
      gradient: 'from-slate-950 via-teal-950 to-cyan-950',
      glow: 'bg-teal-400/20',
      accentText: 'text-teal-300',
      icon: PiggyBank,
    };
  }
  if (n.includes('general savings') || acc.type === 'Savings') {
    return {
      shortLabel: 'Savings',
      badge: 'Savings Vault',
      gradient: 'from-stone-950 via-amber-950 to-slate-900',
      glow: 'bg-amber-400/20',
      accentText: 'text-amber-300',
      icon: Sparkles,
    };
  }
  if (acc.type === 'Credit') {
    return {
      shortLabel: acc.name.split(' ')[0] || 'Credit',
      badge: 'Credit Card',
      gradient: 'from-zinc-950 via-rose-950 to-slate-900',
      glow: 'bg-rose-400/20',
      accentText: 'text-rose-300',
      icon: CreditCard,
    };
  }
  return {
    shortLabel: acc.name.split(' ')[0] || 'Account',
    badge: acc.type || 'Account',
    gradient: 'from-slate-900 via-slate-800 to-slate-900',
    glow: 'bg-sky-400/15',
    accentText: 'text-sky-300',
    icon: Wallet,
  };
}

function parseLocalDate(dateStr?: string | null): Date {
  if (!dateStr) return new Date();
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length === 3) {
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    return new Date(year, month, day);
  }
  return new Date(dateStr);
}

const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
};

export default function MobileTransactionPage() {
  const router = useRouter();
  const auth = useAuth();
  const db = useFirestore();
  const { toast } = useToast();

  // Selected month state for viewing/logging across months
  const [selectedMonthDate, setSelectedMonthDate] = useState<Date>(() => startOfMonth(new Date()));
  const [isMonthPickerOpen, setIsMonthPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState<number>(() => new Date().getFullYear());

  const selectedMonthString = useMemo(() => format(selectedMonthDate, 'yyyy-MM'), [selectedMonthDate]);
  const currentMonthLabel = useMemo(() => format(selectedMonthDate, 'MMMM yyyy'), [selectedMonthDate]);
  const startOfCurrMonth = useMemo(() => format(startOfMonth(selectedMonthDate), 'yyyy-MM-dd'), [selectedMonthDate]);
  const endOfCurrMonth = useMemo(() => format(endOfMonth(selectedMonthDate), 'yyyy-MM-dd'), [selectedMonthDate]);

  const {
    transactions,
    accounts,
    categories,
    isLoading: isLoadingData,
    addTransaction,
  } = useTransactionLedger(startOfCurrMonth, endOfCurrMonth);

  const { budgetItems: monthlyBudgetItems } = useMonthlyBudget(selectedMonthString);

  // Active full-screen view (Home | Expense | Income | Transfer)
  const [activeView, setActiveView] = useState<MobileView>('home');
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [formAccountId, setFormAccountId] = useState<string>('');

  // Form States
  const [amount, setAmount] = useState<string>('');
  const [description, setDescription] = useState('');
  const [destinationAccountId, setDestinationAccountId] = useState<string>('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [date, setDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isIOUPayment, setIsIOUPayment] = useState(false);
  const [paidById, setPaidById] = useState<string>('');
  const [budgetItemName, setBudgetItemName] = useState<string>('');

  // Split transaction states
  const [isSplitTransaction, setIsSplitTransaction] = useState(false);
  const [splits, setSplits] = useState<MobileSplitItem[]>([]);
  const [payeesList, setPayeesList] = useState<string[]>([]);
  const [sinkingFunds, setSinkingFunds] = useState<SavingsItem[]>([]);

  // Real-time listener for payees (autocompletion)
  useEffect(() => {
    if (!db) return;
    const q = query(collection(db, 'payees'), orderBy('name', 'asc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(doc => doc.data().name as string);
      setPayeesList(list);
    }, (error) => {
      console.error('Failed to load payees in mobile:', error);
    });
    return () => unsubscribe();
  }, [db]);

  // Real-time listener for sinking funds
  useEffect(() => {
    if (!db) return;
    const q = query(collection(db, 'sinking-funds'), orderBy('name', 'asc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setSinkingFunds(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as SavingsItem)));
    }, (error) => {
      console.error('Failed to load sinking funds in mobile:', error);
    });
    return () => unsubscribe();
  }, [db]);

  // Filter to find IOU accounts
  const iouAccounts = useMemo(() => accounts.filter(a => a.type === 'IOU'), [accounts]);
  const splitwiseAccount = useMemo(
    () =>
      iouAccounts.find(a => a.name.trim().toLowerCase() === 'splitwise') ||
      accounts.find(a => a.name.trim().toLowerCase().includes('splitwise')) ||
      iouAccounts[0] ||
      null,
    [iouAccounts, accounts]
  );

  // Build sorted leaf categories with "Parent › Child" labels for clean mobile picking
  const { leafCategories, categoryLabelMap } = useMemo(() => {
    const byId = new Map(categories.map(c => [c.id, c]));
    const parentIds = new Set<string>();
    categories.forEach(c => {
      if (c.parentId && c.parentId !== 'null' && c.parentId !== 'undefined') {
        parentIds.add(c.parentId);
      }
    });

    const labelMap: Record<string, string> = {};
    categories.forEach(c => {
      const parent = c.parentId ? byId.get(c.parentId) : undefined;
      labelMap[c.id] = parent ? `${parent.name} › ${c.name}` : c.name;
    });

    const leaves = categories
      .filter(c => !parentIds.has(c.id))
      .map(c => ({
        ...c,
        displayLabel: labelMap[c.id] || c.name,
      }))
      .sort((a, b) => a.displayLabel.localeCompare(b.displayLabel));

    return {
      leafCategories: leaves.length > 0 ? leaves : categories.map(c => ({ ...c, displayLabel: c.name })),
      categoryLabelMap: labelMap,
    };
  }, [categories]);

  // Retrieve breakdown & sinking fund options for any category
  const getCategoryBreakdownOptions = useCallback((catId: string): CategoryBreakdownOption[] => {
    if (!catId) return [];
    const cat = categories.find(c => c.id === catId);
    const isSinkingFunds = catId === SINKING_FUNDS_CATEGORY_ID || cat?.name?.toLowerCase().trim() === 'sinking funds';

    if (isSinkingFunds && sinkingFunds.length > 0) {
      return sinkingFunds.map((sf): CategoryBreakdownOption => {
        const bal = new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency: sf.currency || 'CAD',
        }).format(sf.amount || 0);
        const statusLabel = sf.status === 'inactive' ? ' [Inactive]' : '';
        return {
          name: sf.name,
          sinkingFundId: sf.id,
          label: `${sf.name} (${bal})${statusLabel}`,
          isSinkingFund: true,
        };
      });
    }

    const budgetItem = monthlyBudgetItems.find((b: any) => b.categoryId === catId);
    return (budgetItem?.breakdown?.filter((b: any) => b.name !== 'Default') || []).map((b: any): CategoryBreakdownOption => ({
      name: b.name,
      label: b.name,
      sinkingFundId: undefined,
      isSinkingFund: false,
    }));
  }, [categories, sinkingFunds, monthlyBudgetItems]);

  const breakdownOptions = useMemo(() => getCategoryBreakdownOptions(categoryId), [getCategoryBreakdownOptions, categoryId]);

  // Calculator Integration
  const setIsCalculatorOpen = useFloatingCalculator(state => state.setIsOpen);
  const setIsCalculatorMinimized = useFloatingCalculator(state => state.setIsMinimized);
  const setOnUseCalculatorResult = useFloatingCalculator(state => state.setOnUseResult);

  // Wealthsimple primary accounts in priority order
  const filteredAccounts = useMemo(() => {
    const matchedIds = new Set<string>();
    const ordered: AccountDetails[] = [];

    for (const targetName of WEALTHSIMPLE_ACCOUNT_ORDER) {
      const normalized = targetName.toLowerCase().replace(/\.$/, '');
      const match = accounts.find(
        a => a.name.trim().toLowerCase().replace(/\.$/, '') === normalized
      );
      if (match && !matchedIds.has(match.id)) {
        ordered.push(match);
        matchedIds.add(match.id);
      }
    }

    accounts.forEach(acc => {
      if (matchedIds.has(acc.id)) return;
      const lower = acc.name.toLowerCase();
      if (lower.includes('wealthsimple') && !lower.includes('mastercard')) {
        ordered.push(acc);
        matchedIds.add(acc.id);
      }
    });

    if (ordered.length > 0) return ordered;
    return accounts.slice(0, 5);
  }, [accounts]);

  // Embla Carousel Setup for looping
  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: true, align: 'center' });

  // Sync selected account with active carousel slide
  useEffect(() => {
    if (!emblaApi) return;

    const onSelect = () => {
      const selectedIndex = emblaApi.selectedScrollSnap();
      const activeAccount = filteredAccounts[selectedIndex];
      if (activeAccount && activeAccount.id !== selectedAccountId) {
        setSelectedAccountId(activeAccount.id);
      }
    };

    emblaApi.on('select', onSelect);
    return () => {
      emblaApi.off('select', onSelect);
    };
  }, [emblaApi, filteredAccounts, selectedAccountId]);

  // Sync carousel slide when returning to home or changing selected account
  useEffect(() => {
    if (!emblaApi || !selectedAccountId || activeView !== 'home') return;
    const activeIndex = filteredAccounts.findIndex(a => a.id === selectedAccountId);
    if (activeIndex !== -1 && emblaApi.selectedScrollSnap() !== activeIndex) {
      emblaApi.scrollTo(activeIndex, true);
    }
  }, [emblaApi, selectedAccountId, filteredAccounts, activeView]);

  // Set default account when accounts load
  useEffect(() => {
    if (filteredAccounts.length > 0 && !selectedAccountId) {
      setSelectedAccountId(filteredAccounts[0].id);
    }
  }, [filteredAccounts, selectedAccountId]);

  // Set default category when categories load
  useEffect(() => {
    if (leafCategories.length > 0 && !categoryId) {
      setCategoryId(leafCategories[0].id);
    }
  }, [leafCategories, categoryId]);

  // Reset form when switching into a transaction view
  useEffect(() => {
    if (activeView === 'home') return;
    const nowMonthStr = format(new Date(), 'yyyy-MM');
    const defaultDate =
      selectedMonthString === nowMonthStr
        ? format(new Date(), 'yyyy-MM-dd')
        : `${selectedMonthString}-01`;
    const activeAcct = accounts.find(a => a.id === selectedAccountId);
    const isIouSelected = activeView === 'expense' && activeAcct?.type === 'IOU';
    const defaultCashAccountId =
      activeAcct?.type === 'IOU'
        ? (filteredAccounts.find(a => a.type !== 'IOU')?.id || selectedAccountId)
        : selectedAccountId;

    setAmount('');
    setDescription('');
    setDestinationAccountId(activeView === 'transfer' && activeAcct?.type === 'IOU' ? activeAcct.id : '');
    setFormAccountId(defaultCashAccountId);
    setDate(defaultDate);
    setIsIOUPayment(isIouSelected);
    setPaidById(isIouSelected && activeAcct ? activeAcct.id : '');
    setBudgetItemName('');
    setIsSplitTransaction(false);
    setSplits([]);
    if (leafCategories.length > 0) {
      setCategoryId(leafCategories[0].id);
    }
  }, [activeView, leafCategories, selectedAccountId, selectedMonthString, accounts]);

  // Reset budgetItemName when category changes
  useEffect(() => {
    setBudgetItemName('');
  }, [categoryId]);

  // Auto-populate default paidById when isIOUPayment becomes active
  useEffect(() => {
    if (isIOUPayment && iouAccounts.length > 0 && !paidById) {
      setPaidById(iouAccounts[0].id);
    }
  }, [isIOUPayment, iouAccounts, paidById]);

  // Compute monthly activity stats & recent transactions per account
  const accountStatsMap = useMemo(() => {
    const map = new Map<string, { count: number; outflows: number; inflows: number }>();
    for (const tx of transactions) {
      const effectiveSourceId = tx.paidById || tx.sourceAccountId;
      if (effectiveSourceId) {
        const cur = map.get(effectiveSourceId) || { count: 0, outflows: 0, inflows: 0 };
        cur.count += 1;
        cur.outflows += Number(tx.amount) || 0;
        map.set(effectiveSourceId, cur);
      }
      if (Array.isArray(tx.splits)) {
        const creditedIds = new Set<string>();
        for (const sp of tx.splits) {
          if (sp.destinationAccountId && (sp.type === 'income' || sp.type === 'transfer')) {
            const cur = map.get(sp.destinationAccountId) || { count: 0, outflows: 0, inflows: 0 };
            if (!creditedIds.has(sp.destinationAccountId) && sp.destinationAccountId !== effectiveSourceId) {
              cur.count += 1;
              creditedIds.add(sp.destinationAccountId);
            }
            cur.inflows += Number(sp.amount) || 0;
            map.set(sp.destinationAccountId, cur);
          }
        }
      }
    }
    return map;
  }, [transactions]);

  const selectedAccount = useMemo(() => {
    return accounts.find(a => a.id === selectedAccountId) || filteredAccounts[0];
  }, [accounts, selectedAccountId, filteredAccounts]);

  const recentAccountTransactions = useMemo(() => {
    if (!selectedAccountId) return [];
    const matching = transactions.filter(tx => {
      if (tx.sourceAccountId === selectedAccountId || tx.paidById === selectedAccountId) return true;
      return Array.isArray(tx.splits) && tx.splits.some(sp => sp.destinationAccountId === selectedAccountId);
    });
    return matching.slice(0, 25).map((tx: Transaction) => {
      const isSource = tx.sourceAccountId === selectedAccountId || tx.paidById === selectedAccountId;
      const incomingSplitTotal = (tx.splits || [])
        .filter(sp => sp.destinationAccountId === selectedAccountId && (sp.type === 'income' || sp.type === 'transfer'))
        .reduce((sum, sp) => sum + (Number(sp.amount) || 0), 0);
      const isInflow = !isSource && incomingSplitTotal > 0;
      const displayAmount = isInflow ? incomingSplitTotal : Number(tx.amount) || 0;
      const firstSplit = tx.splits?.[0];
      const subtitle =
        tx.paidById === selectedAccountId
          ? `IOU · ${firstSplit?.budgetItemName || (firstSplit?.categoryId ? categoryLabelMap[firstSplit.categoryId] : 'Expense')}`
          : (tx.splits?.length || 0) > 1
            ? `${tx.splits.length} splits`
            : firstSplit?.type === 'transfer'
              ? 'Transfer'
              : firstSplit?.type === 'income'
                ? 'Income'
                : firstSplit?.budgetItemName ||
                  (firstSplit?.categoryId ? categoryLabelMap[firstSplit.categoryId] : null) ||
                  'Expense';
      return {
        id: tx.id,
        description: tx.description || subtitle,
        subtitle,
        dateLabel: format(parseLocalDate(tx.date), 'MMM d'),
        amount: displayAmount,
        isInflow,
        isTransfer: firstSplit?.type === 'transfer',
      };
    });
  }, [transactions, selectedAccountId, categoryLabelMap]);

  // Quick 50/50 split with Splitwise helper
  const handleSplitHalfWithSplitwise = () => {
    if (!splitwiseAccount) return;
    const parsedTotal = parseFloat(amount);
    let myHalf = '';
    let partnerHalf = '';
    if (!isNaN(parsedTotal) && parsedTotal > 0) {
      const half = Math.round((parsedTotal / 2) * 100) / 100;
      myHalf = half.toFixed(2);
      partnerHalf = (Math.round((parsedTotal - half) * 100) / 100).toFixed(2);
    }
    setIsIOUPayment(false);
    setIsSplitTransaction(true);
    setSplits([
      {
        id: generateUUID(),
        type: 'expense',
        amount: myHalf,
        categoryId: categoryId || (leafCategories[0]?.id || ''),
        budgetItemName: budgetItemName || '',
        destinationAccountId: '',
      },
      {
        id: generateUUID(),
        type: 'transfer',
        amount: partnerHalf,
        categoryId: '',
        budgetItemName: '',
        destinationAccountId: splitwiseAccount.id,
      },
    ]);
  };

  // Toggle split mode
  const toggleSplitTransaction = (enable: boolean) => {
    setIsSplitTransaction(enable);
    if (enable && splits.length === 0) {
      const parsedTotal = parseFloat(amount);
      let split1Amt = '';
      let split2Amt = '';
      if (!isNaN(parsedTotal) && parsedTotal > 0) {
        const half = Math.round((parsedTotal / 2) * 100) / 100;
        split1Amt = half.toFixed(2);
        split2Amt = (Math.round((parsedTotal - half) * 100) / 100).toFixed(2);
      }
      setSplits([
        {
          id: generateUUID(),
          type: 'expense',
          amount: split1Amt,
          categoryId: categoryId || (leafCategories[0]?.id || ''),
          budgetItemName: budgetItemName || '',
          destinationAccountId: '',
        },
        {
          id: generateUUID(),
          type: 'expense',
          amount: split2Amt,
          categoryId: leafCategories[1]?.id || leafCategories[0]?.id || '',
          budgetItemName: '',
          destinationAccountId: '',
        },
      ]);
    }
  };

  const handleAddSplit = (type: 'expense' | 'transfer' = 'expense') => {
    const currentTotal = parseFloat(amount) || 0;
    const currentSplitsTotal = splits.reduce((sum, s) => sum + (parseFloat(s.amount) || 0), 0);
    const remaining = Math.max(0, Math.round((currentTotal - currentSplitsTotal) * 100) / 100);
    const activeAcctId = formAccountId || selectedAccountId;

    setSplits(prev => [
      ...prev,
      {
        id: generateUUID(),
        type,
        amount: remaining > 0 ? remaining.toFixed(2) : '',
        categoryId: leafCategories[0]?.id || '',
        budgetItemName: '',
        destinationAccountId: accounts.find(a => a.id !== activeAcctId)?.id || '',
      },
    ]);
  };

  const handleRemoveSplit = (index: number) => {
    if (splits.length <= 2) {
      toast({
        title: 'Minimum 2 Splits Required',
        description: 'A split transaction must have at least 2 splits. Turn off Split Transaction to log as a single item.',
      });
      return;
    }
    setSplits(prev => prev.filter((_, i) => i !== index));
  };

  const handleUpdateSplit = (index: number, updates: Partial<MobileSplitItem>) => {
    setSplits(prev => {
      const next = [...prev];
      next[index] = { ...next[index], ...updates };
      return next;
    });
  };

  const handleFillRemaining = (index: number) => {
    const currentTotal = parseFloat(amount) || 0;
    const otherSplitsTotal = splits.reduce((sum, s, i) => (i === index ? sum : sum + (parseFloat(s.amount) || 0)), 0);
    const remaining = Math.max(0, Math.round((currentTotal - otherSplitsTotal) * 100) / 100);
    handleUpdateSplit(index, { amount: remaining.toFixed(2) });
  };

  const handleSyncTotalToSplits = () => {
    const sum = splits.reduce((s, split) => s + (parseFloat(split.amount) || 0), 0);
    if (sum > 0) {
      setAmount(sum.toFixed(2));
    }
  };

  // Bind calculator result callback
  const handleOpenCalculator = (target: 'standalone' | 'amount' | { splitIndex: number } = 'amount') => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    if (target === 'standalone') {
      setOnUseCalculatorResult(null);
    } else {
      setOnUseCalculatorResult((value) => {
        if (target === 'amount') {
          setAmount(value);
        } else {
          handleUpdateSplit(target.splitIndex, { amount: value });
        }
        setIsCalculatorOpen(false);
      });
    }
    setIsCalculatorOpen(true);
    setIsCalculatorMinimized(false);
  };

  const splitsSum = useMemo(() => {
    return splits.reduce((sum, s) => sum + (parseFloat(s.amount) || 0), 0);
  }, [splits]);

  const totalNum = useMemo(() => {
    return parseFloat(amount) || 0;
  }, [amount]);

  const remainingSplitAmount = useMemo(() => {
    return Math.round((totalNum - splitsSum) * 100) / 100;
  }, [totalNum, splitsSum]);

  const isSplitsValid = useMemo(() => {
    if (!isSplitTransaction) return true;
    if (splits.length < 2) return false;
    if (totalNum <= 0) return false;
    if (Math.abs(remainingSplitAmount) >= 0.01) return false;
    return splits.every(s => {
      const a = parseFloat(s.amount);
      if (isNaN(a) || a <= 0) return false;
      if (s.type === 'expense' && !s.categoryId) return false;
      if (s.type === 'transfer' && !s.destinationAccountId) return false;
      return true;
    });
  }, [isSplitTransaction, splits, totalNum, remainingSplitAmount]);

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      router.push('/login');
    } catch (error) {
      toast({
        title: 'Error signing out',
        description: 'Please try again.',
        variant: 'destructive',
      });
    }
  };

  const handleSwitchToDesktop = () => {
    sessionStorage.setItem('forceDesktop', 'true');
    router.push('/budget');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activeView === 'home') return;

    const effectiveAccountId = formAccountId || selectedAccountId;
    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      toast({
        title: 'Invalid Amount',
        description: 'Please enter a valid amount greater than 0.',
        variant: 'destructive',
      });
      return;
    }

    if (!effectiveAccountId) {
      toast({
        title: 'Account Required',
        description: 'Please select an account.',
        variant: 'destructive',
      });
      return;
    }

    if (activeView === 'transfer' && !destinationAccountId) {
      toast({
        title: 'Destination Account Required',
        description: 'Please select a destination account.',
        variant: 'destructive',
      });
      return;
    }

    if (activeView === 'transfer' && effectiveAccountId === destinationAccountId) {
      toast({
        title: 'Invalid Transfer',
        description: 'Source and destination accounts must be different.',
        variant: 'destructive',
      });
      return;
    }

    setIsSubmitting(true);

    try {
      const transactionData: any = {
        description: description || (activeView === 'transfer' ? 'Transfer' : ''),
        amount: numAmount,
        date: date,
      };

      if (activeView === 'expense') {
        if (isIOUPayment) {
          transactionData.paidById = paidById;
        } else {
          transactionData.sourceAccountId = effectiveAccountId;
        }

        if (isSplitTransaction) {
          if (!isSplitsValid) {
            if (Math.abs(remainingSplitAmount) >= 0.01) {
              toast({
                title: 'Splits Mismatch',
                description: `Sum of splits ($${splitsSum.toFixed(2)}) must equal total ($${numAmount.toFixed(2)}). Difference: $${Math.abs(remainingSplitAmount).toFixed(2)}`,
                variant: 'destructive',
              });
              setIsSubmitting(false);
              return;
            }
            toast({
              title: 'Incomplete Splits',
              description: 'Please ensure every split has a valid amount and category or destination account.',
              variant: 'destructive',
            });
            setIsSubmitting(false);
            return;
          }

          transactionData.splits = splits.map(s => {
            const splitAmt = parseFloat(s.amount);
            if (s.type === 'expense') {
              let sfId = s.sinkingFundId;
              if (!sfId && s.budgetItemName) {
                const matched = sinkingFunds.find(sf => sf.name.trim().toLowerCase() === s.budgetItemName.trim().toLowerCase());
                if (matched) sfId = matched.id;
              }
              return {
                id: s.id || generateUUID(),
                type: 'expense' as const,
                amount: splitAmt,
                categoryId: s.categoryId,
                budgetItemName: s.budgetItemName || undefined,
                sinkingFundId: sfId || undefined,
              };
            } else {
              return {
                id: s.id || generateUUID(),
                type: 'transfer' as const,
                amount: splitAmt,
                destinationAccountId: s.destinationAccountId,
              };
            }
          });
        } else {
          let sfId: string | undefined;
          if (budgetItemName) {
            const matched = sinkingFunds.find(sf => sf.name.trim().toLowerCase() === budgetItemName.trim().toLowerCase());
            if (matched) sfId = matched.id;
          }
          transactionData.splits = [{
            id: generateUUID(),
            type: 'expense' as const,
            amount: numAmount,
            categoryId: categoryId,
            budgetItemName: budgetItemName || undefined,
            sinkingFundId: sfId || undefined,
          }];
        }
      } else if (activeView === 'income') {
        transactionData.splits = [{
          id: generateUUID(),
          type: 'income' as const,
          amount: numAmount,
          destinationAccountId: effectiveAccountId,
        }];
      } else if (activeView === 'transfer') {
        transactionData.sourceAccountId = effectiveAccountId;
        transactionData.splits = [{
          id: generateUUID(),
          type: 'transfer' as const,
          amount: numAmount,
          destinationAccountId: destinationAccountId,
        }];
      }

      await addTransaction(transactionData);
      // Keep the submitted account selected when returning home (if it's in the deck)
      if (filteredAccounts.some(a => a.id === effectiveAccountId)) {
        setSelectedAccountId(effectiveAccountId);
      }
      setActiveView('home');
    } catch (err) {
      // Error toast is handled inside addTransaction
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoadingData) {
    return (
      <div className="fixed inset-0 flex h-dvh items-center justify-center bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900">
        <div className="flex flex-col items-center gap-3">
          <div className="h-12 w-12 rounded-2xl bg-emerald-500/15 flex items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="text-sm text-muted-foreground font-semibold">Loading your Wealthsimple accounts...</p>
        </div>
      </div>
    );
  }

  const navItems: { id: MobileView; label: string; icon: typeof Home }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'expense', label: 'Log Expense', icon: ArrowUpRight },
    { id: 'income', label: 'Log Income', icon: ArrowDownLeft },
    { id: 'transfer', label: 'Log Transfer', icon: ArrowRightLeft },
  ];

  const activeFormTitle =
    activeView === 'expense'
      ? isSplitTransaction
        ? 'Log Split Expense'
        : 'Log Expense'
      : activeView === 'income'
        ? 'Log Income'
        : 'Log Transfer';

  return (
    <div
      className="fixed inset-0 h-dvh w-full flex flex-col bg-gradient-to-b from-slate-50 via-background to-slate-100/80 dark:from-slate-950 dark:via-background dark:to-slate-900/90 mobile-page overflow-hidden no-print"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))',
      }}
    >
      {/* Top App Bar */}
      <header className="px-4 pb-2 flex items-center justify-between flex-shrink-0 max-w-md mx-auto w-full">
        <div className="min-w-0">
          <Popover
            open={isMonthPickerOpen}
            onOpenChange={(open) => {
              setIsMonthPickerOpen(open);
              if (open) setPickerYear(selectedMonthDate.getFullYear());
            }}
          >
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Change month and year"
                className="inline-flex items-center gap-1.5 -ml-2 px-2 py-1 rounded-xl hover:bg-foreground/[0.06] active:scale-[0.98] transition-all"
              >
                <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {currentMonthLabel}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground/80" aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-3 rounded-2xl shadow-xl">
              <div className="flex items-center justify-between mb-2.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Previous year"
                  className="h-8 w-8 rounded-xl"
                  onClick={() => setPickerYear(y => y - 1)}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </Button>
                <span className="text-sm font-extrabold tabular-nums">{pickerYear}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Next year"
                  className="h-8 w-8 rounded-xl"
                  onClick={() => setPickerYear(y => y + 1)}
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {Array.from({ length: 12 }).map((_, monthIdx) => {
                  const d = new Date(pickerYear, monthIdx, 1);
                  const isCurrentSelected =
                    selectedMonthDate.getFullYear() === pickerYear &&
                    selectedMonthDate.getMonth() === monthIdx;
                  return (
                    <button
                      key={monthIdx}
                      type="button"
                      onClick={() => {
                        setSelectedMonthDate(d);
                        setIsMonthPickerOpen(false);
                      }}
                      className={cn(
                        'h-9 rounded-xl text-xs font-semibold transition-colors',
                        isCurrentSelected
                          ? 'bg-foreground text-background shadow-xs'
                          : 'hover:bg-secondary text-foreground'
                      )}
                    >
                      {format(d, 'MMM')}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2.5 pt-2.5 border-t border-border/60 flex items-center justify-between gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 flex-1 text-xs rounded-xl"
                  onClick={() => {
                    setSelectedMonthDate(prev => subMonths(prev, 1));
                    setIsMonthPickerOpen(false);
                  }}
                >
                  Prev
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-8 flex-1 text-xs rounded-xl font-semibold"
                  onClick={() => {
                    setSelectedMonthDate(startOfMonth(new Date()));
                    setIsMonthPickerOpen(false);
                  }}
                >
                  <Calendar className="h-3 w-3 mr-1" aria-hidden="true" />
                  Today
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 flex-1 text-xs rounded-xl"
                  onClick={() => {
                    setSelectedMonthDate(prev => addMonths(prev, 1));
                    setIsMonthPickerOpen(false);
                  }}
                >
                  Next
                </Button>
              </div>
            </PopoverContent>
          </Popover>
          <h1 className="text-xl font-black tracking-tight text-foreground leading-tight [text-wrap:balance]">
            {activeView === 'home' ? 'TaskTrack' : activeFormTitle}
          </h1>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Open calculator"
            onClick={() => handleOpenCalculator('standalone')}
            className="h-11 w-11 rounded-2xl bg-card/80 border border-border/70 shadow-xs text-muted-foreground hover:text-foreground"
          >
            <CalcIcon className="h-5 w-5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Switch to desktop version"
            onClick={handleSwitchToDesktop}
            className="h-11 w-11 rounded-2xl bg-card/80 border border-border/70 shadow-xs text-muted-foreground hover:text-foreground"
          >
            <Monitor className="h-5 w-5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Sign out"
            onClick={handleSignOut}
            className="h-11 w-11 rounded-2xl bg-card/80 border border-border/70 shadow-xs text-muted-foreground hover:text-destructive"
          >
            <LogOut className="h-5 w-5" aria-hidden="true" />
          </Button>
        </div>
      </header>

      {/* Main View Content */}
      {activeView === 'home' ? (
        <div className="flex-1 min-h-0 flex flex-col max-w-md mx-auto w-full">
          {/* Wealthsimple Account Card Deck (Pinned Top) */}
          <section aria-label="Wealthsimple accounts" className="px-4 pb-3 flex-shrink-0 space-y-2">
            <div className="overflow-hidden w-full cursor-grab active:cursor-grabbing -mx-1 px-1" ref={emblaRef}>
              <div className="flex">
                {filteredAccounts.map((acc, index) => {
                  const isSelected = acc.id === selectedAccountId;
                  const theme = getAccountCardTheme(acc);
                  const CardIcon = theme.icon;
                  const stats = accountStatsMap.get(acc.id);
                  const balance = acc.balance || 0;

                  return (
                    <div key={acc.id} className="flex-[0_0_100%] min-w-0 px-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAccountId(acc.id);
                          if (emblaApi) emblaApi.scrollTo(index);
                        }}
                        className={cn(
                          'w-full min-h-[148px] p-5 rounded-3xl text-left text-white relative overflow-hidden select-none flex flex-col justify-between transition-all duration-300 bg-gradient-to-br shadow-xl',
                          theme.gradient,
                          isSelected
                            ? 'ring-2 ring-emerald-400/50 shadow-emerald-950/20'
                            : 'opacity-85 scale-[0.98]'
                        )}
                      >
                        <div
                          className={cn(
                            'pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full blur-2xl',
                            theme.glow
                          )}
                          aria-hidden="true"
                        />
                        <div
                          className="pointer-events-none absolute -left-8 -bottom-12 h-32 w-32 rounded-full bg-white/5 blur-xl"
                          aria-hidden="true"
                        />

                        <div className="relative z-10 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full bg-white/10 backdrop-blur-xs',
                                theme.accentText
                              )}
                            >
                              {theme.badge}
                            </span>
                            <p className="text-sm font-bold text-white/95 mt-1.5 leading-snug">
                              {acc.name}
                            </p>
                          </div>
                          <div className="h-9 w-9 rounded-2xl bg-white/10 backdrop-blur-xs flex items-center justify-center shrink-0">
                            <CardIcon className={cn('h-4 w-4', theme.accentText)} aria-hidden="true" />
                          </div>
                        </div>

                        <div className="relative z-10 flex items-end justify-between gap-2 pt-3">
                          <div>
                            <span className="text-[10px] uppercase tracking-wider text-white/55 font-semibold block">
                              {acc.type === 'IOU'
                                ? balance > 0.005
                                  ? 'Owed to You'
                                  : balance < -0.005
                                    ? 'You Owe'
                                    : 'Settled Up'
                                : 'Current Balance'}
                            </span>
                            <p className="text-3xl font-black tracking-tight tabular-nums leading-tight mt-0.5">
                              {formatCurrency(acc.type === 'IOU' ? Math.abs(balance) : balance)}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            {isSelected && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 border border-emerald-400/30">
                                <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden="true" />
                                Active
                              </span>
                            )}
                            <span className="text-[10px] text-white/55 font-medium tabular-nums">
                              {stats && stats.count > 0
                                ? `${stats.count} ${stats.count === 1 ? 'tx' : 'txs'} in ${format(selectedMonthDate, 'MMM')}`
                                : 'Swipe cards'}
                            </span>
                          </div>
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {filteredAccounts.length > 1 && (
              <div className="flex items-center justify-center gap-1.5 pt-0.5" aria-hidden="true">
                {filteredAccounts.map((acc) => {
                  const isSelected = acc.id === selectedAccountId;
                  return (
                    <span
                      key={acc.id}
                      className={cn(
                        'h-1.5 rounded-full transition-all duration-300',
                        isSelected
                          ? 'w-5 bg-slate-900 dark:bg-emerald-400'
                          : 'w-1.5 bg-muted-foreground/30'
                      )}
                    />
                  );
                })}
              </div>
            )}
          </section>

          {/* Expanded Recent Activity Feed (Scrolls smoothly behind the floating capsule pill) */}
          <div className="flex-1 min-h-0 px-4 flex flex-col">
            <section
              aria-label="Recent activity"
              className="flex-1 min-h-0 flex flex-col rounded-t-3xl bg-card/90 border border-b-0 border-border/70 shadow-sm overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-border/60 flex items-center justify-between gap-2 flex-shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="h-7 w-7 rounded-xl bg-secondary flex items-center justify-center shrink-0">
                    <Receipt className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-foreground truncate">
                      {selectedAccount?.name || 'Recent Activity'}
                    </h2>
                    <p className="text-[11px] text-muted-foreground leading-none mt-0.5">
                      {recentAccountTransactions.length > 0
                        ? `${recentAccountTransactions.length} ${recentAccountTransactions.length === 1 ? 'transaction' : 'transactions'} · ${currentMonthLabel}`
                        : `No activity in ${currentMonthLabel}`}
                    </p>
                  </div>
                </div>
                {selectedAccount && (accountStatsMap.get(selectedAccount.id)?.outflows || 0) > 0 && (
                  <div className="text-right shrink-0">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">Spent</span>
                    <span className="text-xs font-bold tabular-nums text-foreground">
                      {formatCurrency(accountStatsMap.get(selectedAccount.id)?.outflows || 0)}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-x-none touch-pan-y pb-28">
                {recentAccountTransactions.length > 0 ? (
                  <ul className="divide-y divide-border/50">
                    {recentAccountTransactions.map((tx) => (
                      <li key={tx.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-accent/20 transition-colors">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={cn(
                              'h-9 w-9 rounded-2xl flex items-center justify-center shrink-0',
                              tx.isInflow
                                ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                                : 'bg-foreground/[0.06] text-foreground/75'
                            )}
                          >
                            {tx.isInflow ? (
                              <ArrowDownLeft className="h-4 w-4 stroke-[2.25]" aria-hidden="true" />
                            ) : tx.isTransfer ? (
                              <ArrowRightLeft className="h-4 w-4 stroke-[2]" aria-hidden="true" />
                            ) : (
                              <ArrowUpRight className="h-4 w-4 stroke-[2.25]" aria-hidden="true" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-foreground truncate">{tx.description}</p>
                            <p className="text-xs text-muted-foreground truncate">
                              {tx.dateLabel} · {tx.subtitle}
                            </p>
                          </div>
                        </div>
                        <span
                          className={cn(
                            'text-sm font-bold tabular-nums shrink-0',
                            tx.isInflow
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-foreground'
                          )}
                        >
                          {tx.isInflow ? '+' : '-'}
                          {formatCurrency(tx.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="h-full min-h-[200px] flex flex-col items-center justify-center px-6 py-8 text-center">
                    <div className="h-12 w-12 rounded-2xl bg-secondary/80 flex items-center justify-center mb-3 text-muted-foreground">
                      <Receipt className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-bold text-foreground">No activity in {format(selectedMonthDate, 'MMMM')}</p>
                    <p className="text-xs text-muted-foreground mt-1 max-w-[240px] [text-wrap:pretty]">
                      Transactions logged on <strong>{selectedAccount?.name}</strong> for {currentMonthLabel} will appear here.
                    </p>
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      ) : (
        /* Full-Page Transaction View (Expense | Income | Transfer) */
        <form
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 flex flex-col max-w-md mx-auto w-full px-4 overflow-x-hidden"
        >
          <div
            className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-x-none touch-pan-y space-y-4 pt-1 pb-32"
            style={{ scrollPaddingBottom: '7rem' }}
          >
            {/* Oversized Amount Card */}
            <div className="rounded-3xl bg-card border border-border/75 p-4 shadow-sm space-y-2 min-w-0 max-w-full overflow-hidden">
              <div className="flex justify-between items-center">
                <Label htmlFor="amount" className="font-bold text-[11px] text-muted-foreground uppercase tracking-wider">
                  {activeView === 'expense' && isSplitTransaction ? 'Total Transaction Amount' : 'Amount'}
                </Label>
                {activeView === 'expense' && isSplitTransaction && splitsSum > 0 && Math.abs(totalNum - splitsSum) > 0.001 && (
                  <button
                    type="button"
                    onClick={handleSyncTotalToSplits}
                    className="text-xs text-primary hover:underline font-semibold"
                  >
                    Set to Splits ({formatCurrency(splitsSum)})
                  </button>
                )}
              </div>
              <div className="relative flex items-center rounded-2xl bg-secondary/45 border border-border/70 focus-within:ring-2 focus-within:ring-foreground/20 focus-within:border-foreground/30 transition-all">
                <span className="pl-4 text-3xl font-black text-muted-foreground select-none" aria-hidden="true">$</span>
                <Input
                  id="amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                  className="border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 text-3xl font-black tabular-nums h-16 pl-2 pr-14 w-full box-border"
                  autoFocus
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Open calculator for amount"
                  onClick={() => handleOpenCalculator('amount')}
                  className="absolute right-2 h-11 w-11 rounded-xl text-muted-foreground hover:text-foreground hover:bg-background/60"
                >
                  <CalcIcon className="h-5 w-5" aria-hidden="true" />
                </Button>
              </div>
            </div>

            {/* Core Transaction Details Card */}
            <div className="rounded-3xl bg-card border border-border/75 p-4 shadow-sm space-y-3.5 min-w-0 max-w-full overflow-hidden">
              {/* Source / Destination Account Selector */}
              {!(activeView === 'expense' && isIOUPayment) && (
                <div className="space-y-1.5 w-full">
                  <Label htmlFor="mobile-source-account" className="font-semibold text-xs text-muted-foreground">
                    {activeView === 'income' ? 'Deposit To Account' : activeView === 'transfer' ? 'From Account' : 'Paid From Account'}
                  </Label>
                  <Select value={formAccountId || selectedAccountId} onValueChange={setFormAccountId}>
                    <SelectTrigger id="mobile-source-account" className="h-12 text-left rounded-2xl w-full box-border">
                      <SelectValue placeholder="Select account" />
                    </SelectTrigger>
                    <SelectContent>
                      {filteredAccounts
                        .filter(acc => acc.type !== 'IOU')
                        .map((acc) => (
                          <SelectItem key={acc.id} value={acc.id}>
                            {acc.name} ({formatCurrency(acc.balance || 0)})
                          </SelectItem>
                        ))}
                      {accounts
                        .filter(a => !filteredAccounts.some(fa => fa.id === a.id) && a.type !== 'IOU')
                        .map((acc) => (
                          <SelectItem key={acc.id} value={acc.id}>
                            {acc.name} ({formatCurrency(acc.balance || 0)})
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Transfer Destination */}
              {activeView === 'transfer' && (
                <div className="space-y-1.5 w-full">
                  <Label htmlFor="destinationAccount" className="font-semibold text-xs text-muted-foreground">Transfer To</Label>
                  <Select value={destinationAccountId} onValueChange={setDestinationAccountId}>
                    <SelectTrigger id="destinationAccount" className="h-12 text-left rounded-2xl w-full box-border">
                      <SelectValue placeholder="Select destination account" />
                    </SelectTrigger>
                    <SelectContent>
                      {filteredAccounts
                        .filter((a) => a.id !== (formAccountId || selectedAccountId))
                        .map((acc) => (
                          <SelectItem key={acc.id} value={acc.id}>
                            {acc.name} ({formatCurrency(acc.balance || 0)})
                          </SelectItem>
                        ))}
                      {accounts
                        .filter(
                          (a) =>
                            a.id !== (formAccountId || selectedAccountId) &&
                            !filteredAccounts.some(fa => fa.id === a.id)
                        )
                        .map((acc) => (
                          <SelectItem key={acc.id} value={acc.id}>
                            {acc.name} ({formatCurrency(acc.balance || 0)})
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Payee / Description */}
              <div className="space-y-1.5 w-full">
                <Label htmlFor="description" className="font-semibold text-xs text-muted-foreground">
                  {activeView === 'transfer' ? 'Description (Optional)' : 'Payee / Description'}
                </Label>
                <Input
                  id="description"
                  type="text"
                  list="mobile-payees-list"
                  placeholder={activeView === 'transfer' ? 'Transfer details' : 'Enter payee or description'}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="h-12 rounded-2xl w-full box-border"
                  required={activeView !== 'transfer'}
                />
                <datalist id="mobile-payees-list">
                  {payeesList.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>

              {/* Date */}
              <div className="space-y-1.5 w-full min-w-0 max-w-full">
                <Label htmlFor="date" className="font-semibold text-xs text-muted-foreground">Date</Label>
                <div className="w-full min-w-0 max-w-full overflow-hidden rounded-2xl">
                  <Input
                    id="date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                    className="h-12 rounded-2xl w-full max-w-full min-w-0 box-border appearance-none block [&::-webkit-date-and-time-value]:text-left"
                  />
                </div>
              </div>
            </div>

            {/* Expense Options: Category / Split / IOU */}
            {activeView === 'expense' && (
              <div className="rounded-3xl bg-card border border-border/75 p-4 shadow-sm space-y-3.5 min-w-0 max-w-full overflow-hidden">
                {/* Paid by IOU Switch */}
                <div className="flex items-center justify-between rounded-2xl border border-border/70 p-3 bg-secondary/30">
                  <div className="flex items-center gap-2">
                    <Handshake className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <span className="text-xs font-semibold">Paid by IOU</span>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label="Splitwise and IOU guide"
                          className="h-6 w-6 p-0 hover:bg-transparent text-muted-foreground hover:text-primary"
                        >
                          <Info className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-72 p-3 text-xs rounded-2xl" side="top" align="start">
                        <h4 className="font-semibold mb-1 text-primary">Splitwise / IOU Guide</h4>
                        <div className="text-muted-foreground space-y-1">
                          <div>
                            <h5 className="font-semibold text-foreground">If You Paid (Partner owes half):</h5>
                            <p>1. Keep this switch <b>OFF</b>.</p>
                            <p>2. Select the account paid with.</p>
                            <p>3. Enter <b>full amount</b>.</p>
                            <p>4. Turn on <b>Split Transaction</b> below to allocate your share as an Expense and partner&apos;s share as a Transfer to Splitwise.</p>
                          </div>
                          <div className="pt-1 mt-1 border-t">
                            <h5 className="font-semibold text-foreground">If Partner Paid (You owe half):</h5>
                            <p>1. Turn this switch <b>ON</b>.</p>
                            <p>2. Set &quot;Paid By&quot; to <b>Splitwise</b>.</p>
                            <p>3. Enter <b>your half of the cost</b>.</p>
                            <p>4. Select the category for the expense.</p>
                          </div>
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>
                  <Switch checked={isIOUPayment} onCheckedChange={setIsIOUPayment} aria-label="Paid by IOU" />
                </div>

                {/* Paid By Selector */}
                {isIOUPayment && (
                  <div className="space-y-1.5 w-full">
                    <Label htmlFor="paidBy" className="font-semibold text-xs text-muted-foreground">Paid By</Label>
                    <Select value={paidById} onValueChange={setPaidById}>
                      <SelectTrigger id="paidBy" className="h-12 text-left rounded-2xl w-full box-border">
                        <SelectValue placeholder="Select who paid" />
                      </SelectTrigger>
                      <SelectContent>
                        {iouAccounts.map((acc) => (
                          <SelectItem key={acc.id} value={acc.id}>
                            {acc.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {/* Split Transaction Switch + 1-Tap 50/50 with Splitwise */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between rounded-2xl border border-border/70 p-3 bg-secondary/30">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Split className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        <span className="text-xs font-semibold">Split Transaction</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">Divide across categories or accounts</p>
                    </div>
                    <Switch
                      checked={isSplitTransaction}
                      onCheckedChange={toggleSplitTransaction}
                      aria-label="Split transaction"
                    />
                  </div>
                  {!isIOUPayment && splitwiseAccount && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSplitHalfWithSplitwise}
                      className="w-full h-10 rounded-2xl text-xs font-semibold border-dashed border-teal-500/40 text-teal-700 dark:text-teal-300 hover:bg-teal-500/10 gap-1.5"
                    >
                      <Handshake className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Split 50/50 with {splitwiseAccount.name}</span>
                    </Button>
                  )}
                </div>

                {isSplitTransaction ? (
                  <div className="space-y-3 pt-1">
                    {/* Status Banner */}
                    <div
                      className={cn(
                        'rounded-2xl p-3 border text-xs flex flex-col gap-1.5 transition-colors',
                        Math.abs(remainingSplitAmount) < 0.01 && totalNum > 0
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                          : remainingSplitAmount > 0
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-400'
                            : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-400'
                      )}
                    >
                      <div className="flex justify-between items-center font-bold tabular-nums">
                        <span>Total: {formatCurrency(totalNum)}</span>
                        <span>Assigned: {formatCurrency(splitsSum)}</span>
                      </div>
                      <div className="flex justify-between items-center text-[11px]">
                        {Math.abs(remainingSplitAmount) < 0.01 && totalNum > 0 ? (
                          <span className="flex items-center gap-1 font-semibold">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Splits equal total amount
                          </span>
                        ) : remainingSplitAmount > 0 ? (
                          <span className="flex items-center gap-1 font-semibold tabular-nums">
                            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" /> Remaining: {formatCurrency(remainingSplitAmount)}
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 font-semibold tabular-nums">
                            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" /> Over total by: {formatCurrency(Math.abs(remainingSplitAmount))}
                          </span>
                        )}

                        {totalNum === 0 && splitsSum > 0 && (
                          <button
                            type="button"
                            onClick={handleSyncTotalToSplits}
                            className="underline font-bold hover:opacity-80"
                          >
                            Set Total to {formatCurrency(splitsSum)}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Split Cards */}
                    <div className="space-y-2.5">
                      {splits.map((split, index) => {
                        const splitBreakdowns = getCategoryBreakdownOptions(split.categoryId);
                        const parsedSplitAmt = parseFloat(split.amount) || 0;
                        const showFillRemaining = remainingSplitAmount > 0 && Math.abs(parsedSplitAmt - remainingSplitAmount) > 0.001;
                        const activeAcctId = formAccountId || selectedAccountId;

                        return (
                          <div key={split.id} className="rounded-2xl border border-border bg-secondary/20 p-3 space-y-2.5">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                                  Split {index + 1}
                                </span>
                                <div className="flex rounded-lg border bg-background/80 p-0.5 text-[10px]">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateSplit(index, { type: 'expense' })}
                                    className={cn(
                                      'px-2.5 py-1 rounded-md font-bold transition-all',
                                      split.type === 'expense'
                                        ? 'bg-foreground text-background shadow-xs'
                                        : 'text-muted-foreground hover:text-foreground'
                                    )}
                                  >
                                    Expense
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateSplit(index, {
                                        type: 'transfer',
                                        destinationAccountId:
                                          split.destinationAccountId ||
                                          accounts.find(a => a.id !== activeAcctId)?.id ||
                                          '',
                                      })
                                    }
                                    className={cn(
                                      'px-2.5 py-1 rounded-md font-bold transition-all',
                                      split.type === 'transfer'
                                        ? 'bg-foreground text-background shadow-xs'
                                        : 'text-muted-foreground hover:text-foreground'
                                    )}
                                  >
                                    Transfer
                                  </button>
                                </div>
                              </div>

                              {splits.length > 2 && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Remove split ${index + 1}`}
                                  onClick={() => handleRemoveSplit(index)}
                                  className="h-8 w-8 text-muted-foreground hover:text-destructive p-0"
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                                </Button>
                              )}
                            </div>

                            <div className="space-y-1">
                              <div className="flex justify-between items-center">
                                <Label className="text-[11px] font-semibold text-muted-foreground">Split Amount ($)</Label>
                                {showFillRemaining && (
                                  <button
                                    type="button"
                                    onClick={() => handleFillRemaining(index)}
                                    className="text-[11px] text-primary hover:underline font-semibold"
                                  >
                                    + Fill Remaining ({formatCurrency(remainingSplitAmount)})
                                  </button>
                                )}
                              </div>
                              <div className="relative flex rounded-xl w-full">
                                <Input
                                  type="number"
                                  inputMode="decimal"
                                  step="0.01"
                                  placeholder="0.00"
                                  value={split.amount}
                                  onChange={(e) => handleUpdateSplit(index, { amount: e.target.value })}
                                  className="pr-11 h-11 text-sm rounded-xl w-full tabular-nums bg-background"
                                  required
                                />
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Calculator for split ${index + 1}`}
                                  onClick={() => handleOpenCalculator({ splitIndex: index })}
                                  className="absolute right-0.5 top-0.5 h-10 w-10 text-muted-foreground hover:text-foreground hover:bg-transparent"
                                >
                                  <CalcIcon className="h-4 w-4" aria-hidden="true" />
                                </Button>
                              </div>
                            </div>

                            {split.type === 'expense' ? (
                              <div className="space-y-2">
                                <div className="space-y-1">
                                  <Label className="text-[11px] font-semibold text-muted-foreground">Category</Label>
                                  <Select
                                    value={split.categoryId}
                                    onValueChange={(val) =>
                                      handleUpdateSplit(index, {
                                        categoryId: val,
                                        budgetItemName: '',
                                        sinkingFundId: undefined,
                                      })
                                    }
                                  >
                                    <SelectTrigger className="h-11 text-xs rounded-xl w-full bg-background">
                                      <SelectValue placeholder="Select category" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {leafCategories.map((cat) => (
                                        <SelectItem key={cat.id} value={cat.id} className="text-xs">
                                          {cat.displayLabel}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>

                                {splitBreakdowns.length > 0 && (
                                  <div className="space-y-1">
                                    <Label className="text-[11px] font-semibold text-muted-foreground">Budget Item / Sinking Fund</Label>
                                    <Select
                                      value={split.budgetItemName}
                                      onValueChange={(val) => {
                                        const opt = splitBreakdowns.find((o: CategoryBreakdownOption) => o.name === val);
                                        handleUpdateSplit(index, {
                                          budgetItemName: val,
                                          sinkingFundId: opt?.sinkingFundId,
                                        });
                                      }}
                                    >
                                      <SelectTrigger className="h-11 text-xs rounded-xl w-full bg-background">
                                        <SelectValue placeholder="Select specific item" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {splitBreakdowns.map((opt: CategoryBreakdownOption) => (
                                          <SelectItem key={opt.name} value={opt.name} className="text-xs">
                                            {opt.label || opt.name}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <Label className="text-[11px] font-semibold text-muted-foreground">Transfer To</Label>
                                <Select
                                  value={split.destinationAccountId}
                                  onValueChange={(val) => handleUpdateSplit(index, { destinationAccountId: val })}
                                >
                                  <SelectTrigger className="h-11 text-xs rounded-xl w-full bg-background">
                                    <SelectValue placeholder="Select destination account" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {accounts
                                      .filter((a) => a.id !== activeAcctId)
                                      .map((acc) => (
                                        <SelectItem key={acc.id} value={acc.id} className="text-xs">
                                          {acc.name} ({acc.type})
                                        </SelectItem>
                                      ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            )}
                          </div>
                        );
                      })}

                      <div className="flex gap-2 pt-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleAddSplit('expense')}
                          className="flex-1 h-10 rounded-xl text-xs font-semibold border-dashed gap-1.5"
                        >
                          <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Expense Split</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleAddSplit('transfer')}
                          className="flex-1 h-10 rounded-xl text-xs font-semibold border-dashed gap-1.5"
                        >
                          <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Transfer Split</span>
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="space-y-1.5 w-full">
                      <Label htmlFor="category" className="font-semibold text-xs text-muted-foreground">Category</Label>
                      <Select value={categoryId} onValueChange={setCategoryId}>
                        <SelectTrigger id="category" className="h-12 text-left rounded-2xl w-full box-border">
                          <SelectValue placeholder="Select category" />
                        </SelectTrigger>
                        <SelectContent>
                          {leafCategories.map((cat) => (
                            <SelectItem key={cat.id} value={cat.id}>
                              {cat.displayLabel}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {breakdownOptions.length > 0 && (
                      <div className="space-y-1.5 w-full">
                        <Label htmlFor="budgetItem" className="font-semibold text-xs text-muted-foreground">Budget Item</Label>
                        <Select value={budgetItemName} onValueChange={setBudgetItemName}>
                          <SelectTrigger id="budgetItem" className="h-12 text-left rounded-2xl w-full box-border">
                            <SelectValue placeholder="Select a specific item" />
                          </SelectTrigger>
                          <SelectContent>
                            {breakdownOptions.map((opt) => (
                              <SelectItem key={opt.name} value={opt.name}>
                                {opt.label || opt.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Submit Button (Inside Scroll Area Above Floating Pill) */}
            <Button
              type="submit"
              className="w-full h-14 text-base font-extrabold rounded-2xl bg-slate-900 hover:bg-slate-800 text-white dark:bg-emerald-400 dark:hover:bg-emerald-300 dark:text-slate-950 shadow-lg transition-all active:scale-[0.98]"
              disabled={isSubmitting || (activeView === 'expense' && isSplitTransaction && !isSplitsValid)}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  Saving...
                </>
              ) : (
                <>
                  <Check className="mr-2 h-5 w-5 stroke-[2.5]" aria-hidden="true" />
                  {activeView === 'expense' && isSplitTransaction
                    ? 'Save Split Expense'
                    : activeView === 'expense'
                      ? 'Save Expense'
                      : activeView === 'income'
                        ? 'Save Income'
                        : 'Save Transfer'}
                </>
              )}
            </Button>
          </div>
        </form>
      )}

      {/* Subtle Bottom Fade Mask Behind Floating Capsule */}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 h-24 z-20 bg-gradient-to-t from-background via-background/75 to-transparent"
        aria-hidden="true"
      />

      {/* Floating Capsule Bottom Navigation Pill (Home | Expense | Income | Transfer) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed left-1/2 -translate-x-1/2 z-30"
        style={{
          bottom: 'max(1rem, env(safe-area-inset-bottom, 0px))',
        }}
      >
        <div className="flex items-center gap-2 rounded-full bg-zinc-900/95 dark:bg-zinc-900/95 border border-white/10 p-1.5 shadow-[0_12px_36px_rgba(0,0,0,0.32)] backdrop-blur-xl">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                title={item.label}
                onClick={() => setActiveView(item.id)}
                className={cn(
                  'h-12 w-12 rounded-full flex items-center justify-center transition-all duration-200 active:scale-90',
                  isActive
                    ? 'bg-emerald-400 text-slate-950 shadow-md shadow-emerald-400/25'
                    : 'text-white/65 hover:text-white hover:bg-white/10'
                )}
              >
                <Icon
                  className={cn('h-5 w-5', isActive ? 'stroke-[2.5]' : 'stroke-[2]')}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
