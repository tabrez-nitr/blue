'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Pencil, Receipt, X } from 'lucide-react';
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

  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editMerchant, setEditMerchant] = useState('');
  const [editCategory, setEditCategory] = useState<string>(EXPENSE_CATEGORIES[0]);

  const { data: pending = [] } = useQuery<PendingTxDTO[]>({
    queryKey: ['pending-transactions'],
    queryFn: () => apiFetch('/api/pending-transactions'),
    refetchInterval: 30_000,
  });

  const active = pending.find((p) => !dismissedIds.has(p.id)) ?? null;

  // Trigger native phone/OS notification via ServiceWorkerRegistration (required on Android/iOS)
  // with fallback to window.Notification on desktop browsers that support it.
  useEffect(() => {
    if (!active || typeof window === 'undefined' || !('Notification' in window)) return;
    if (window.Notification.permission !== 'granted') return;

    const seenKey = `orbit-notif-${active.id}`;
    if (sessionStorage.getItem(seenKey)) return;
    sessionStorage.setItem(seenKey, '1');

    const title = `${formatINR(active.amountPaise ?? 0, { hideAmount: hideFinancials })} paid to ${active.merchant}`;
    const body = `Suggested category: ${active.suggestedCategory}`;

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
  }, [active, hideFinancials]);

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

          <div className="flex items-center gap-2 pt-1">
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
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
