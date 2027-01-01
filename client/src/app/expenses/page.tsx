'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarDays, Check, HandCoins, Inbox, Pencil, PieChart, Plus, SlidersHorizontal, Trash2, Wallet, X } from 'lucide-react';
import { Badge, Button, Card, CardHeader, CardTitle, EmptyState, Input } from '@/components/ui/primitives';
import { LendingSection } from '@/components/LendingSection';
import { ExpenseCategoryChart } from '@/components/ExpenseCategoryChart';
import { apiFetch } from '@/lib/api';
import { EXPENSE_CATEGORIES, formatDisplayDate, formatINR, rupeesToPaise } from '@/lib/shared';
import { useUIStore } from '@/stores/uiStore';
import { cn } from '@/lib/utils';
import type { PendingTxDTO } from '@/components/PendingExpenseToast';

interface TxItem {
  id: string;
  type: 'expense' | 'income' | 'transfer' | 'refund';
  amountPaise: number;
  merchant: string;
  category: string;
  paymentMethod: string;
  source?: string;
  occurredAt: string;
}

function getLocalIso(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2027';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function daysAgoIso(days: number): string {
  return getLocalIso(new Date(Date.now() - days * 86_400_000));
}

type DatePreset = 'all' | 'today' | '7d' | 'month' | 'custom';

export default function ExpensesPage() {
  const queryClient = useQueryClient();
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const hideFinancials = useUIStore((s) => s.hideFinancials);

  const todayIso = useMemo(() => getLocalIso(), []);
  const monthStartIso = useMemo(() => `${todayIso.slice(0, 7)}-01`, [todayIso]);

  const [section, setSection] = useState<'expenses' | 'lending'>('expenses');
  const [filterOpen, setFilterOpen] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const [preset, setPreset] = useState<DatePreset>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  const [editing, setEditing] = useState<TxItem | null>(null);
  const [editType, setEditType] = useState<'expense' | 'income' | 'transfer' | 'refund'>('expense');
  const [editAmount, setEditAmount] = useState('');
  const [editMerchant, setEditMerchant] = useState('');
  const [editCategory, setEditCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [editDate, setEditDate] = useState('');

  const { data = [], isLoading } = useQuery<TxItem[]>({
    queryKey: ['transactions'],
    queryFn: () => apiFetch('/api/transactions'),
  });

  const { data: pending = [] } = useQuery<PendingTxDTO[]>({
    queryKey: ['pending-transactions'],
    queryFn: () => apiFetch('/api/pending-transactions'),
  });

  const applyPreset = (next: DatePreset) => {
    setPreset(next);
    if (next === 'all') {
      setFromDate('');
      setToDate('');
    } else if (next === 'today') {
      setFromDate(todayIso);
      setToDate(todayIso);
    } else if (next === '7d') {
      setFromDate(daysAgoIso(6));
      setToDate(todayIso);
    } else if (next === 'month') {
      setFromDate(monthStartIso);
      setToDate(todayIso);
    }
  };

  const hasDateFilter = Boolean(fromDate || toDate);

  const dateFilteredTransactions = useMemo(() => {
    if (!fromDate && !toDate) return data;
    return data.filter((tx) => {
      const d = tx.occurredAt?.slice(0, 10) ?? '';
      if (!d) return false;
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    });
  }, [data, fromDate, toDate]);

  const filteredTransactions = useMemo(() => {
    if (!selectedCategory) return dateFilteredTransactions;
    return dateFilteredTransactions.filter((tx) => tx.category === selectedCategory);
  }, [dateFilteredTransactions, selectedCategory]);

  const summary = useMemo(() => {
    let spentPaise = 0;
    let incomePaise = 0;
    for (const tx of filteredTransactions) {
      if (tx.type === 'expense') spentPaise += tx.amountPaise;
      else if (tx.type === 'refund') spentPaise = Math.max(0, spentPaise - tx.amountPaise);
      else if (tx.type === 'income') incomePaise += tx.amountPaise;
    }
    return { spentPaise, incomePaise, count: filteredTransactions.length };
  }, [filteredTransactions]);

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
          occurredAt: editDate ? `${editDate}T12:00:00Z` : editing!.occurredAt,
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

  const startEdit = (tx: TxItem) => {
    setEditing(tx);
    setEditType(tx.type);
    setEditAmount(String(tx.amountPaise / 100));
    setEditMerchant(tx.merchant);
    setEditCategory(tx.category);
    setEditDate(tx.occurredAt?.slice(0, 10) ?? todayIso);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em]">
            {section === 'expenses' ? 'Expenses' : 'Lending & Borrowing'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {section === 'expenses' ? (
              <>
                {summary.count} {summary.count === 1 ? 'transaction' : 'transactions'} ·{' '}
                <span className="font-mono-nums text-[var(--text-primary)]">
                  Spent {formatINR(summary.spentPaise, { hideAmount: hideFinancials })}
                </span>
                {summary.incomePaise > 0 ? (
                  <span className="font-mono-nums text-emerald-400">
                    {' '}· +{formatINR(summary.incomePaise, { hideAmount: hideFinancials })}
                  </span>
                ) : null}
              </>
            ) : (
              'Tracked separately from expenses and monthly budget.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {section === 'expenses' ? (
            <>
              <Button
                size="sm"
                variant={filterOpen || hasDateFilter ? 'secondary' : 'outline'}
                onClick={() => setFilterOpen((v) => !v)}
                className={cn(hasDateFilter && 'border-emerald-500/40 text-emerald-400')}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Filter
                {hasDateFilter ? <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> : null}
              </Button>
              <Button
                size="sm"
                variant={chartOpen ? 'secondary' : 'outline'}
                onClick={() => setChartOpen((v) => !v)}
                className={cn(chartOpen && 'border-emerald-500/40 text-emerald-400')}
              >
                <PieChart className="h-3.5 w-3.5" />
                Graph
              </Button>
              <Button size="sm" onClick={() => openQuickAdd('expense')}>
                <Plus className="h-4 w-4" /> Log Transaction
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {/* Section Switcher: Expenses vs Lending & Borrowing */}
      <div className="inline-flex p-1 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
        <button
          type="button"
          onClick={() => setSection('expenses')}
          className={cn(
            'inline-flex items-center gap-2 h-8 px-3.5 rounded-lg text-xs font-medium transition-colors cursor-pointer',
            section === 'expenses'
              ? 'bg-[var(--elevated)] text-[var(--text-primary)] border border-[var(--border)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
          )}
        >
          <Wallet className="h-3.5 w-3.5 text-emerald-400" /> Expenses
        </button>
        <button
          type="button"
          onClick={() => setSection('lending')}
          className={cn(
            'inline-flex items-center gap-2 h-8 px-3.5 rounded-lg text-xs font-medium transition-colors cursor-pointer',
            section === 'lending'
              ? 'bg-[var(--elevated)] text-[var(--text-primary)] border border-[var(--border)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
          )}
        >
          <HandCoins className="h-3.5 w-3.5 text-amber-400" /> Lending &amp; Borrowing
        </button>
      </div>

      {section === 'lending' ? (
        <LendingSection />
      ) : (
        <>

      {/* Collapsible Date Range Filter Panel */}
      <AnimatePresence initial={false}>
        {filterOpen ? (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <Card className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      ['all', 'All dates'],
                      ['today', 'Today'],
                      ['7d', 'Last 7 days'],
                      ['month', 'This month'],
                      ['custom', 'Custom range'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => applyPreset(key)}
                      className={cn(
                        'h-8 px-3 rounded-full text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap',
                        preset === key
                          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          : 'bg-[var(--elevated)]/60 text-[var(--text-secondary)] border-[var(--border)] hover:text-[var(--text-primary)]'
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {hasDateFilter ? (
                  <button
                    type="button"
                    onClick={() => applyPreset('all')}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--elevated)] cursor-pointer transition-colors"
                  >
                    <X className="h-3.5 w-3.5" /> Clear
                  </button>
                ) : null}
              </div>

              {(preset === 'custom' || hasDateFilter) ? (
                <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[var(--border)]/60">
                  <CalendarDays className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
                  <label className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <span>From</span>
                    <Input
                      type="date"
                      value={fromDate}
                      max={toDate || undefined}
                      onChange={(e) => {
                        setPreset('custom');
                        setFromDate(e.target.value);
                      }}
                      className="h-8 px-2.5 w-[148px] text-xs font-mono-nums"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <span>To</span>
                    <Input
                      type="date"
                      value={toDate}
                      min={fromDate || undefined}
                      onChange={(e) => {
                        setPreset('custom');
                        setToDate(e.target.value);
                      }}
                      className="h-8 px-2.5 w-[148px] text-xs font-mono-nums"
                    />
                  </label>
                </div>
              ) : null}
            </Card>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Pending Approvals (shown only when there are pending items) */}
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

      {/* Collapsible Category Spending Graph (synced with active date filter) */}
      <AnimatePresence initial={false}>
        {chartOpen ? (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <ExpenseCategoryChart
              transactions={dateFilteredTransactions}
              hideFinancials={hideFinancials}
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Transactions List */}
      {!isLoading && filteredTransactions.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Wallet className="h-5 w-5 text-emerald-400" />}
            title={hasDateFilter ? 'No expenses in selected range' : 'No transactions recorded'}
            description={
              hasDateFilter
                ? 'Try adjusting the From / To dates or clear the filter to view all transactions.'
                : 'Record UPI, card, or cash expenses in integer paise precision.'
            }
            action={
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {hasDateFilter ? (
                  <Button variant="secondary" onClick={() => applyPreset('all')}>Show all dates</Button>
                ) : null}
                <Button onClick={() => openQuickAdd('expense')}>
                  <Plus className="h-4 w-4" /> Log Expense
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <Card>
          <div className="divide-y divide-[var(--border)]">
            {filteredTransactions.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{tx.merchant}</p>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {tx.category} · {String(tx.paymentMethod).toUpperCase()} ·{' '}
                    <span className="font-mono-nums">
                      {formatDisplayDate(tx.occurredAt, 'Asia/Kolkata', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                    {tx.source === 'gmail' ? ' · Auto-detected' : ''}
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

      {/* Edit Transaction Modal */}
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
                <div className="grid grid-cols-2 gap-2">
                  <select value={editCategory} onChange={(e) => setEditCategory(e.target.value)} className="h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm">
                    {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <Input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} className="font-mono-nums" />
                </div>
                <div className="flex justify-end gap-2.5 pt-2">
                  <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  <Button type="submit" disabled={updateTxMutation.isPending}>{updateTxMutation.isPending ? 'Saving...' : 'Save Changes'}</Button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
        </>
      )}
    </div>
  );
}
