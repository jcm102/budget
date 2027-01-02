'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { AccountDetails } from '@/types';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface CustomizeKeyAccountsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: AccountDetails[];
  selectedIds: string[];
  defaultIds: string[];
  onSave: (nextIds: string[]) => Promise<void>;
  title?: string;
  description?: string;
  saveLabel?: string;
}

export function CustomizeKeyAccountsDialog({
  open,
  onOpenChange,
  accounts,
  selectedIds,
  defaultIds,
  onSave,
  title = 'Customize Key Account Balances',
  description = 'Choose which accounts appear on your Budget Overview page and arrange their display order.',
  saveLabel = 'Save Cards',
}: CustomizeKeyAccountsDialogProps) {
  const [draftIds, setDraftIds] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setDraftIds(selectedIds);
    }
  }, [open, selectedIds]);

  const accountMap = useMemo(
    () =>
      accounts.reduce((map, acc) => {
        map[acc.id] = acc;
        return map;
      }, {} as Record<string, AccountDetails>),
    [accounts]
  );

  const selectedAccounts = useMemo(
    () => draftIds.map(id => accountMap[id]).filter((a): a is AccountDetails => Boolean(a)),
    [draftIds, accountMap]
  );

  const availableAccounts = useMemo(() => {
    const selectedSet = new Set(draftIds);
    return accounts
      .filter(acc => !selectedSet.has(acc.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [accounts, draftIds]);

  const handleAdd = (id: string) => {
    setDraftIds(prev => (prev.includes(id) ? prev : [...prev, id]));
  };

  const handleRemove = (id: string) => {
    setDraftIds(prev => prev.filter(item => item !== id));
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    setDraftIds(prev => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleResetDefaults = () => {
    setDraftIds(defaultIds);
  };

  const handleSave = async () => {
    try {
      setIsSaving(true);
      await onSave(draftIds);
      onOpenChange(false);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <SlidersHorizontal className="h-5 w-5 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription>
            {description}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] overflow-y-auto pr-2 -mr-2">
          <div className="space-y-5 pr-1">
            {/* Selected accounts in display order */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Displayed Cards ({selectedAccounts.length})
                </h4>
                {defaultIds.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-muted-foreground"
                    onClick={handleResetDefaults}
                  >
                    <RotateCcw className="h-3 w-3 mr-1" />
                    Reset Defaults
                  </Button>
                )}
              </div>

              {selectedAccounts.length === 0 ? (
                <div className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
                  No accounts selected. Add accounts from the list below.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {selectedAccounts.map((acc, index) => (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between gap-2 rounded-md border bg-card px-3 py-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-mono text-muted-foreground w-4 shrink-0">
                          {index + 1}.
                        </span>
                        <span className="text-sm font-medium truncate">{acc.name}</span>
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 shrink-0">
                          {acc.type}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          disabled={index === 0}
                          title="Move up"
                          onClick={() => handleMove(index, -1)}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          disabled={index === selectedAccounts.length - 1}
                          title="Move down"
                          onClick={() => handleMove(index, 1)}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          title="Remove from Key Accounts"
                          onClick={() => handleRemove(acc.id)}
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Available accounts to add */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Add Accounts ({availableAccounts.length})
              </h4>
              {availableAccounts.length === 0 ? (
                <p className="text-xs text-muted-foreground py-2">
                  All accounts are already displayed.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {availableAccounts.map(acc => (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => handleAdd(acc.id)}
                      className="w-full flex items-center justify-between gap-2 rounded-md border bg-muted/20 hover:bg-accent/50 px-3 py-2 text-left transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm truncate">{acc.name}</span>
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 shrink-0">
                          {acc.type}
                        </Badge>
                      </div>
                      <span className="inline-flex items-center text-xs text-primary font-medium shrink-0">
                        <Plus className="h-3.5 w-3.5 mr-0.5" />
                        Add
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={isSaving} onClick={handleSave}>
            {isSaving ? 'Saving...' : saveLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
