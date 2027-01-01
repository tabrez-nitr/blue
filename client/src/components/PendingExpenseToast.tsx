'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Pencil, Plus, Receipt, X } from 'lucide-react';
import { Button, Input } from './ui/primitives';
import { apiFetch } from '@/lib/api';
import { EXPENSE_CATEGORIES, formatINR, rupeesToPaise } from '@/lib/shared';
import { useUIStore } from '@/stores/uiStore';

export interface PendingTxDTO {
  id: string;
  amountPaise: number | null;
  direction: string;
  merchant: string;
  upiId: string | null;
  suggestedCategory: string;
  bankName: string | null;
  maskedAccount: string | null;
  utrReference: string | null;
  status: string;
  parseConfidence: number;
  occurredAt: string;
  createdAt: string;
}

export function PendingExpenseToast() {
  const queryClient = useQueryClient();
  const hideFinancials = useUIStore((s) => s.hideFinancials);
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);

  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editMerchant, setEditMerchant] = useState('');
  const [editCategory, setEditCategory] = useState<string>(EXPENSE_CATEGORIES[0]);

  const { data: pending = [], isFetchedAfterMount } = useQuery<PendingTxDTO[]>({
    queryKey: ['pending-transactions'],
    queryFn: () => apiFetch('/api/pending-transactions'),
    refetchInterval: 30_000,
  });

  const active = pending.find((p) => !dismissedIds.has(p.id)) ?? null;
  const initializedRef = useRef(false);

  // Play tone & notify ONLY when a brand-new pending transaction arrives (never on app launch)
  useEffect(() => {
    if (typeof window === 'undefined' || !isFetchedAfterMount) return;

    const STORAGE_KEY = 'orbit-notified-tx-ids';
    let seenIds: string[] = [];
    try {
      seenIds = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    } catch {
      seenIds = [];
    }
    const seenSet = new Set(seenIds);

    // First fetch right after opening the app: mark existing pending items silently
    if (!initializedRef.current) {
      initializedRef.current = true;
      if (pending.length > 0) {
        const merged = Array.from(new Set([...seenIds, ...pending.map((p) => p.id)])).slice(-100);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      }
      return;
    }

    if (!active || seenSet.has(active.id)) return;
    seenSet.add(active.id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(seenSet).slice(-100)));

    const title = `${formatINR(active.amountPaise ?? 0, { hideAmount: hideFinancials })} paid to ${active.merchant}`;
    const body = `Suggested category: ${active.suggestedCategory}`;

    if (!('Notification' in window) || window.Notification.permission !== 'granted') return;

    const show = async () => {
      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.ready;
          await reg.showNotification(title, {
            body,
            icon: '/icons/icon-192.png',
            badge: '/icons/icon-192.png',
            tag: `orbit-tx-${active.id}`,
            data: { url: '/expenses', pendingId: active.id },
          });
          return;
        }
      } catch {
        // Fallback below
      }
      try {
        new window.Notification(title, { body, icon: '/logo.png' });
      } catch {
        // Ignore unsupported environments
      }
    };

    void show();
  }, [active, pending, isFetchedAfterMount, hideFinancials]);

  // Daily 6:00 PM & 10:00 PM IST reminder check for remaining pending transactions
  useEffect(() => {
    if (typeof window === 'undefined' || pending.length === 0) return;

    const checkDailyReminder = async () => {
      if (!('Notification' in window) || window.Notification.permission !== 'granted') return;
      const now = new Date();
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hour12: false,
      }).formatToParts(now);

      const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
      const dayKey = `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}-${parts.find((p) => p.type === 'day')?.value}`;
      const slot = hour === 18 ? '6pm' : hour === 22 ? '10pm' : null;
      if (!slot) return;

      const sentKey = `orbit-tx-reminder-${dayKey}-${slot}`;
      if (localStorage.getItem(sentKey)) return;
      localStorage.setItem(sentKey, '1');

      const title = `${slot === '6pm' ? '6:00 PM' : '10:00 PM'} Reminder: ${pending.length} pending`;
      const body = 'Tap to review or add your remaining transactions for today.';

      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.ready;
          await reg.showNotification(title, {
            body,
            icon: '/icons/icon-192.png',
            badge: '/icons/icon-192.png',
            tag: `orbit-reminder-${slot}`,
            data: { url: '/expenses' },
          });
          return;
        }
      } catch {
        // Fallback below
      }
      try {
        new window.Notification(title, { body, icon: '/logo.png' });
      } catch {
        // Ignore unsupported environments
      }
    };

    void checkDailyReminder();
    const timer = window.setInterval(checkDailyReminder, 60_000);
    return () => window.clearInterval(timer);
  }, [pending.length]);

  const approveMutation = useMutation({
    mutationFn: async (item: PendingTxDTO) => {
      if (editingId === item.id) {
        const paise = rupeesToPaise(editAmount);
        if (paise > 0) {
          await apiFetch(`/api/pending-transactions/${item.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              amountPaise: paise,
              merchant: editMerchant.trim() || item.merchant,
              category: editCategory,
            }),
          });
        }
      }
      return apiFetch(`/api/pending-transactions/${item.id}/approve`, { method: 'POST' });
    },
    onSuccess: () => {
      setEditingId(null);
      queryClient.invalidateQueries({ queryKey: ['pending-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const ignoreMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/pending-transactions/${id}/ignore`, { method: 'POST' }),
    onSuccess: () => {
      setEditingId(null);
      queryClient.invalidateQueries({ queryKey: ['pending-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const startEdit = (item: PendingTxDTO) => {
    setEditingId(item.id);
    setEditAmount(item.amountPaise ? String(item.amountPaise / 100) : '');
    setEditMerchant(item.merchant);
    setEditCategory(item.suggestedCategory);
  };

  return (
    <AnimatePresence>
      {active ? (
        <motion.div
          key={active.id}
          initial={{ opacity: 0, y: -16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -16, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 360, damping: 28 }}
          className="fixed top-4 right-4 left-4 sm:left-auto sm:w-[368px] z-50 rounded-2xl glass-bar border border-emerald-500/30 shadow-2xl shadow-black/40 p-4 space-y-3"
          role="alert"
          aria-live="polite"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0">
                <Receipt className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--text-primary)] leading-snug">
                  <span className="font-mono-nums">
                    {formatINR(active.amountPaise ?? 0, { hideAmount: hideFinancials })}
                  </span>{' '}
                  paid to {active.merchant}
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                  Suggested: {active.suggestedCategory}
                  {active.bankName ? ` · ${active.bankName}` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDismissedIds((prev) => new Set(prev).add(active.id))}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--elevated)] cursor-pointer shrink-0"
              aria-label="Dismiss popup"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {editingId === active.id ? (
            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="number"
                  step="0.01"
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  placeholder="Amount (₹)"
                  className="font-mono-nums"
                />
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="h-9 px-2.5 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-xs"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <Input
                value={editMerchant}
                onChange={(e) => setEditMerchant(e.target.value)}
                placeholder="Merchant"
              />
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              size="sm"
              className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white"
              onClick={() => approveMutation.mutate(active)}
              disabled={approveMutation.isPending}
            >
              <Check className="h-3.5 w-3.5" />
              {approveMutation.isPending ? 'Adding...' : 'Add Expense'}
            </Button>
            {editingId !== active.id ? (
              <Button size="sm" variant="secondary" onClick={() => startEdit(active)}>
                <Pencil className="h-3.5 w-3.5" /> Edit
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => ignoreMutation.mutate(active.id)}
              disabled={ignoreMutation.isPending}
            >
              Ignore
            </Button>
          </div>
          <button
            type="button"
            onClick={() => openQuickAdd('expense')}
            className="w-full h-8 rounded-xl border border-dashed border-[var(--border)] hover:border-emerald-500/40 text-xs text-[var(--text-secondary)] hover:text-emerald-400 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Add another transaction
          </button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
