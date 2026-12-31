'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Inbox, Mail, Pencil, Plus, Sparkles, Trash2, Wallet, X } from 'lucide-react';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, EmptyState, Input } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { EXPENSE_CATEGORIES, formatINR, rupeesToPaise } from '@/lib/shared';
import { useUIStore } from '@/stores/uiStore';
import type { PendingTxDTO } from '@/components/PendingExpenseToast';

interface TxItem {
  id: string;
  type: 'expense' | 'income' | 'transfer' | 'refund';
  amountPaise: number;
  merchant: string;
  category: string;
  paymentMethod: string;
  source?: string;
}

interface GmailStatusDTO {
  oauthConfigured: boolean;
  connected: boolean;
  email: string | null;
  lastSyncedAt: string | null;
  supportedBanks: string[];
  devSimulationEnabled: boolean;
}

export default function ExpensesPage() {
  const queryClient = useQueryClient();
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const hideFinancials = useUIStore((s) => s.hideFinancials);

  const [editing, setEditing] = useState<TxItem | null>(null);
  const [editType, setEditType] = useState<'expense' | 'income' | 'transfer' | 'refund'>('expense');
  const [editAmount, setEditAmount] = useState('');
  const [editMerchant, setEditMerchant] = useState('');
  const [editCategory, setEditCategory] = useState<string>(EXPENSE_CATEGORIES[0]);

  const { data = [], isLoading } = useQuery<TxItem[]>({
    queryKey: ['transactions'],
    queryFn: () => apiFetch('/api/transactions'),
  });

  const { data: pending = [] } = useQuery<PendingTxDTO[]>({
    queryKey: ['pending-transactions'],
    queryFn: () => apiFetch('/api/pending-transactions'),
  });

  const { data: gmail } = useQuery<GmailStatusDTO>({
    queryKey: ['gmail-status'],
    queryFn: () => apiFetch('/api/gmail/status'),
  });

  const simulateMutation = useMutation({
    mutationFn: () => apiFetch('/api/pending-transactions/simulate', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pending-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/pending-transactions/${id}/approve`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pending-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const ignoreMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/pending-transactions/${id}/ignore`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pending-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const updateTxMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/transactions/${editing!.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          type: editType,
          amountPaise: rupeesToPaise(editAmount),
          merchant: editMerchant.trim(),
          category: editCategory,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setEditing(null);
    },
  });

  const deleteTxMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/transactions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: () => apiFetch('/api/gmail/disconnect', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['gmail-status'] }),
  });

  const startEdit = (tx: TxItem) => {
    setEditing(tx);
    setEditType(tx.type);
    setEditAmount(String(tx.amountPaise / 100));
    setEditMerchant(tx.merchant);
    setEditCategory(tx.category);
  };

  const requestPushPermission = async () => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      await window.Notification.requestPermission();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em]">Expenses</h1>
          <p className="text-sm text-[var(--text-secondary)]">INR tracking, budgets &amp; bank alert approval inbox.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {gmail?.devSimulationEnabled ? (
            <Button variant="secondary" size="sm" onClick={() => simulateMutation.mutate()} disabled={simulateMutation.isPending}>
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              {simulateMutation.isPending ? 'Sending...' : 'Test bank alert'}
            </Button>
          ) : null}
          <Button size="sm" onClick={() => openQuickAdd('expense')}>
            <Plus className="h-4 w-4" /> Log Transaction
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-emerald-400" />
            <CardTitle>Gmail Transaction Detection</CardTitle>
            <Badge tone={gmail?.connected ? 'emerald' : 'default'}>
              {gmail?.connected ? 'Connected' : gmail?.oauthConfigured ? 'Ready' : 'Optional'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-xl">
            {gmail?.connected
              ? `Monitoring ${gmail.email} (read-only) for ${gmail.supportedBanks.join(', ')}.`
              : `Connect Gmail (OAuth read-only) to auto-detect alerts from ${gmail?.supportedBanks.join(', ') ?? 'HDFC, SBI, ICICI, Axis & Kotak'}.`}
          </p>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button size="sm" variant="outline" onClick={requestPushPermission}>Enable Alerts</Button>
            {gmail?.connected ? (
              <Button size="sm" variant="danger" onClick={() => disconnectMutation.mutate()}>Disconnect</Button>
            ) : gmail?.oauthConfigured ? (
              <a href="/api/gmail/connect"><Button size="sm" variant="secondary">Connect Gmail</Button></a>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {pending.length > 0 ? (
        <Card className="border-amber-500/30">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Inbox className="h-4 w-4 text-amber-400" />
              <CardTitle>Pending Approvals</CardTitle>
              <Badge tone="amber" className="font-mono-nums">{pending.length}</Badge>
            </div>
          </CardHeader>
          <div className="divide-y divide-[var(--border)]">
            {pending.map((p) => (
              <div key={p.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">
                    <span className="font-mono-nums">{formatINR(p.amountPaise ?? 0, { hideAmount: hideFinancials })}</span> · {p.merchant}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">{p.suggestedCategory}{p.bankName ? ` · ${p.bankName}` : ''}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button size="sm" className="bg-emerald-600 hover:bg-emerald-500 text-white" onClick={() => approveMutation.mutate(p.id)}>
                    <Check className="h-3.5 w-3.5" /> Add
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => ignoreMutation.mutate(p.id)}>
                    <X className="h-3.5 w-3.5" /> Ignore
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {!isLoading && data.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Wallet className="h-5 w-5 text-emerald-400" />}
            title="No transactions recorded"
            description="Record UPI, card, or cash expenses in integer paise precision."
            action={<Button onClick={() => openQuickAdd('expense')}><Plus className="h-4 w-4" /> Log Expense</Button>}
          />
        </Card>
      ) : (
        <Card>
          <div className="divide-y divide-[var(--border)]">
            {data.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{tx.merchant}</p>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {tx.category} · {String(tx.paymentMethod).toUpperCase()}{tx.source === 'gmail' ? ' · Auto-detected' : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`font-mono-nums text-sm font-semibold ${tx.type === 'income' ? 'text-emerald-400' : ''}`}>
                    {tx.type === 'income' ? '+' : '-'}{formatINR(tx.amountPaise, { hideAmount: hideFinancials })}
                  </span>
                  <button
                    type="button"
                    onClick={() => startEdit(tx)}
                    className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--elevated)] cursor-pointer transition-colors"
                    aria-label="Edit transaction"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTxMutation.mutate(tx.id)}
                    className="p-2 rounded-lg text-[var(--text-muted)] hover:text-red-400 hover:bg-red-500/10 cursor-pointer transition-colors"
                    aria-label="Delete transaction"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <AnimatePresence>
        {editing ? (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={() => setEditing(null)}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs"
          >
            <motion.div
              initial={{ y: 36, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 36, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 pb-safe space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Edit Transaction</h2>
                <button type="button" onClick={() => setEditing(null)} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--elevated)] cursor-pointer"><X className="h-4 w-4" /></button>
              </div>
              <form
                onSubmit={(e) => { e.preventDefault(); updateTxMutation.mutate(); }}
                className="space-y-3"
              >
                <div className="grid grid-cols-2 gap-2">
                  <select value={editType} onChange={(e) => setEditType(e.target.value as TxItem['type'])} className="h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm capitalize">
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                    <option value="transfer">Transfer</option>
                    <option value="refund">Refund</option>
                  </select>
                  <Input type="number" step="0.01" min="0" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} className="font-mono-nums" required />
                </div>
                <Input value={editMerchant} onChange={(e) => setEditMerchant(e.target.value)} placeholder="Merchant" required />
                <select value={editCategory} onChange={(e) => setEditCategory(e.target.value)} className="w-full h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm">
                  {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <div className="flex justify-end gap-2.5 pt-2">
                  <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  <Button type="submit" disabled={updateTxMutation.isPending}>{updateTxMutation.isPending ? 'Saving...' : 'Save Changes'}</Button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
