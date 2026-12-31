'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  HandCoins,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { Badge, Button, Card, EmptyState, Input } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { formatDisplayDate, formatINR, rupeesToPaise } from '@/lib/shared';
import { useUIStore } from '@/stores/uiStore';
import { cn } from '@/lib/utils';

interface LoanItem {
  id: string;
  direction: 'lent' | 'borrowed';
  personName: string;
  amountPaise: number;
  reason: string | null;
  dueDate: string | null;
  status: 'open' | 'settled';
  settledAt: string | null;
  createdAt: string;
}

export function LendingSection() {
  const queryClient = useQueryClient();
  const hideFinancials = useUIStore((s) => s.hideFinancials);

  const [statusFilter, setStatusFilter] = useState<'open' | 'settled' | 'all'>('open');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LoanItem | null>(null);

  const [direction, setDirection] = useState<'lent' | 'borrowed'>('lent');
  const [personName, setPersonName] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [dueDate, setDueDate] = useState('');

  const { data: loans = [], isLoading } = useQuery<LoanItem[]>({
    queryKey: ['loans'],
    queryFn: () => apiFetch('/api/loans'),
  });

  const summary = useMemo(() => {
    let owedToYouPaise = 0;
    let youOwePaise = 0;
    for (const l of loans) {
      if (l.status !== 'open') continue;
      if (l.direction === 'lent') owedToYouPaise += l.amountPaise;
      else youOwePaise += l.amountPaise;
    }
    return {
      owedToYouPaise,
      youOwePaise,
      netPaise: owedToYouPaise - youOwePaise,
    };
  }, [loans]);

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return loans;
    return loans.filter((l) => l.status === statusFilter);
  }, [loans, statusFilter]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const paise = rupeesToPaise(amount);
      if (paise <= 0) throw new Error('Enter a valid amount in ₹.');
      const payload = {
        direction,
        personName: personName.trim(),
        amountPaise: paise,
        reason: reason.trim() || null,
        dueDate: dueDate || null,
      };
      if (editing) {
        return apiFetch(`/api/loans/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/api/loans', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['loans'] });
      setModalOpen(false);
      setEditing(null);
    },
  });

  const toggleSettledMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'open' | 'settled' }) =>
      apiFetch(`/api/loans/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['loans'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/loans/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['loans'] }),
  });

  const openCreate = (presetDir: 'lent' | 'borrowed' = 'lent') => {
    setEditing(null);
    setDirection(presetDir);
    setPersonName('');
    setAmount('');
    setReason('');
    setDueDate('');
    setModalOpen(true);
  };

  const openEdit = (l: LoanItem) => {
    setEditing(l);
    setDirection(l.direction);
    setPersonName(l.personName);
    setAmount(String(l.amountPaise / 100));
    setReason(l.reason ?? '');
    setDueDate(l.dueDate?.slice(0, 10) ?? '');
    setModalOpen(true);
  };

  return (
    <div className="space-y-5">
      {/* Summary Tiles (completely separate from Expenses / Budget) */}
      <div className="grid grid-cols-3 gap-3">
        <Card className="p-4">
          <p className="text-[11px] text-[var(--text-muted)]">You&apos;re Owed</p>
          <p className="text-base sm:text-lg font-semibold font-mono-nums text-emerald-400 mt-1">
            {formatINR(summary.owedToYouPaise, { hideAmount: hideFinancials })}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] text-[var(--text-muted)]">You Owe</p>
          <p className="text-base sm:text-lg font-semibold font-mono-nums text-amber-400 mt-1">
            {formatINR(summary.youOwePaise, { hideAmount: hideFinancials })}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] text-[var(--text-muted)]">Net Balance</p>
          <p
            className={cn(
              'text-base sm:text-lg font-semibold font-mono-nums mt-1',
              summary.netPaise >= 0 ? 'text-emerald-400' : 'text-red-400'
            )}
          >
            {formatINR(summary.netPaise, { hideAmount: hideFinancials })}
          </p>
        </Card>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex p-0.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
          {(['open', 'settled', 'all'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={cn(
                'h-8 px-3 rounded-[10px] text-xs font-medium capitalize transition-colors cursor-pointer',
                statusFilter === s
                  ? 'bg-[var(--elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              )}
            >
              {s}
            </button>
          ))}
        </div>

        <Button size="sm" onClick={() => openCreate('lent')}>
          <Plus className="h-4 w-4" /> Add Entry
        </Button>
      </div>

      {/* Entries List */}
      {!isLoading && filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<HandCoins className="h-5 w-5 text-amber-400" />}
            title={statusFilter === 'settled' ? 'No settled entries' : 'No lending or borrowing yet'}
            description="Track money given to or taken from others separately — these never affect your expense totals or budget."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <Button size="sm" variant="secondary" onClick={() => openCreate('lent')}>
                  <ArrowUpRight className="h-3.5 w-3.5 text-emerald-400" /> Lent Money
                </Button>
                <Button size="sm" variant="secondary" onClick={() => openCreate('borrowed')}>
                  <ArrowDownLeft className="h-3.5 w-3.5 text-amber-400" /> Borrowed Money
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <Card>
          <div className="divide-y divide-[var(--border)]">
            {filtered.map((l) => (
              <div key={l.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={cn(
                      'h-8 w-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5',
                      l.direction === 'lent'
                        ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
                        : 'bg-amber-500/10 border-amber-500/20 text-amber-400'
                    )}
                  >
                    {l.direction === 'lent' ? (
                      <ArrowUpRight className="h-4 w-4" />
                    ) : (
                      <ArrowDownLeft className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className={cn('text-sm font-medium', l.status === 'settled' && 'line-through text-[var(--text-muted)]')}>
                        {l.personName}
                      </p>
                      <Badge tone={l.status === 'settled' ? 'default' : l.direction === 'lent' ? 'emerald' : 'amber'}>
                        {l.status === 'settled' ? 'Settled' : l.direction === 'lent' ? 'Lent' : 'Borrowed'}
                      </Badge>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      {l.reason || (l.direction === 'lent' ? 'Money given' : 'Money taken')}
                      {l.dueDate
                        ? ` · Due ${formatDisplayDate(`${l.dueDate.slice(0, 10)}T00:00:00`, 'Asia/Kolkata', { day: 'numeric', month: 'short' })}`
                        : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                  <span
                    className={cn(
                      'font-mono-nums text-sm font-semibold mr-1',
                      l.status === 'settled'
                        ? 'text-[var(--text-muted)]'
                        : l.direction === 'lent'
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    )}
                  >
                    {l.direction === 'lent' ? '+' : '-'}
                    {formatINR(l.amountPaise, { hideAmount: hideFinancials })}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      toggleSettledMutation.mutate({
                        id: l.id,
                        status: l.status === 'open' ? 'settled' : 'open',
                      })
                    }
                    className="p-2 rounded-lg text-[var(--text-muted)] hover:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer transition-colors"
                    aria-label={l.status === 'open' ? 'Mark settled' : 'Reopen'}
                    title={l.status === 'open' ? 'Mark settled' : 'Reopen'}
                  >
                    {l.status === 'open' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(l)}
                    className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--elevated)] cursor-pointer transition-colors"
                    aria-label="Edit entry"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate(l.id)}
                    className="p-2 rounded-lg text-[var(--text-muted)] hover:text-red-400 hover:bg-red-500/10 cursor-pointer transition-colors"
                    aria-label="Delete entry"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Add / Edit Modal */}
      <AnimatePresence>
        {modalOpen ? (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={() => setModalOpen(false)}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs"
          >
            <motion.div
              initial={{ y: 36, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 36, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 pb-safe space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">{editing ? 'Edit Entry' : 'Add Lending / Borrowing'}</h2>
                <button type="button" onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--elevated)] cursor-pointer">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveMutation.mutate();
                }}
                className="space-y-3"
              >
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDirection('lent')}
                    className={cn(
                      'h-9 rounded-xl text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer transition-colors',
                      direction === 'lent'
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
                        : 'border-[var(--border)] text-[var(--text-secondary)]'
                    )}
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" /> Lent (Given)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirection('borrowed')}
                    className={cn(
                      'h-9 rounded-xl text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer transition-colors',
                      direction === 'borrowed'
                        ? 'bg-amber-500/15 text-amber-400 border-amber-500/35'
                        : 'border-[var(--border)] text-[var(--text-secondary)]'
                    )}
                  >
                    <ArrowDownLeft className="h-3.5 w-3.5" /> Borrowed (Taken)
                  </button>
                </div>

                <Input
                  value={personName}
                  onChange={(e) => setPersonName(e.target.value)}
                  placeholder="Person's name (e.g. Rohan)"
                  required
                />
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="Amount (₹)"
                    className="font-mono-nums"
                    required
                  />
                  <Input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="font-mono-nums"
                    aria-label="Due date (optional)"
                  />
                </div>
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Note / reason (optional)"
                />

                {saveMutation.isError ? (
                  <p className="text-xs text-red-400">
                    {saveMutation.error instanceof Error ? saveMutation.error.message : 'Could not save entry.'}
                  </p>
                ) : null}

                <div className="flex justify-end gap-2.5 pt-2">
                  <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={saveMutation.isPending}>
                    {saveMutation.isPending ? 'Saving...' : editing ? 'Save Changes' : 'Save Entry'}
                  </Button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
