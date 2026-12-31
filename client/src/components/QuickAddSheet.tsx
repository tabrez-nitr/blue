'use client';

import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarClock, NotebookPen, Target, Wallet, X } from 'lucide-react';
import { useUIStore, type QuickAddTab } from '@/stores/uiStore';
import { Button, Input } from './ui/primitives';
import { apiFetch } from '@/lib/api';
import { EXPENSE_CATEGORIES, OPPORTUNITY_CATEGORIES, TARGET_CATEGORIES, THOUGHT_TYPES, rupeesToPaise } from '@/lib/shared';
import { cn } from '@/lib/utils';

const TABS: { id: QuickAddTab; label: string; icon: React.ReactNode; activeClass: string }[] = [
  { id: 'expense', label: 'Expense', icon: <Wallet className="h-3.5 w-3.5" />, activeClass: 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10' },
  { id: 'target', label: 'Target', icon: <Target className="h-3.5 w-3.5" />, activeClass: 'text-violet-400 border-violet-500/40 bg-violet-500/10' },
  { id: 'thought', label: 'Thought', icon: <NotebookPen className="h-3.5 w-3.5" />, activeClass: 'text-amber-400 border-amber-500/40 bg-amber-500/10' },
  { id: 'event', label: 'Event', icon: <CalendarClock className="h-3.5 w-3.5" />, activeClass: 'text-blue-400 border-blue-500/40 bg-blue-500/10' },
];

export function QuickAddSheet() {
  const open = useUIStore((s) => s.quickAddOpen);
  const tab = useUIStore((s) => s.quickAddTab);
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const closeQuickAdd = useUIStore((s) => s.closeQuickAdd);
  const queryClient = useQueryClient();

  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [expenseCategory, setExpenseCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [txType, setTxType] = useState<'expense' | 'income'>('expense');
  const [targetTitle, setTargetTitle] = useState('');
  const [targetCategory, setTargetCategory] = useState<string>(TARGET_CATEGORIES[2]);
  const [targetValue, setTargetValue] = useState('100');
  const [targetUnit, setTargetUnit] = useState('');
  const [targetDeadline, setTargetDeadline] = useState('');
  const [thoughtContent, setThoughtContent] = useState('');
  const [thoughtType, setThoughtType] = useState<string>('quick_note');
  const [eventTitle, setEventTitle] = useState('');
  const [eventOrg, setEventOrg] = useState('');
  const [eventCategory, setEventCategory] = useState<string>(OPPORTUNITY_CATEGORIES[0]);
  const [eventDeadline, setEventDeadline] = useState('');

  const mutation = useMutation({
    mutationFn: async () => {
      setError(null);
      if (tab === 'expense') {
        const paise = rupeesToPaise(amount);
        if (paise <= 0) throw new Error('Enter a valid amount in ₹.');
        if (!merchant.trim()) throw new Error('Enter a merchant or note.');
        return apiFetch('/api/transactions', {
          method: 'POST',
          body: JSON.stringify({ type: txType, amountPaise: paise, merchant: merchant.trim(), category: expenseCategory, paymentMethod: 'upi' }),
        });
      }
      if (tab === 'target') {
        if (!targetTitle.trim()) throw new Error('Enter a target title.');
        return apiFetch('/api/targets', {
          method: 'POST',
          body: JSON.stringify({ title: targetTitle.trim(), category: targetCategory, targetValue: Number(targetValue) || 100, unit: targetUnit.trim() || null, deadline: targetDeadline || null }),
        });
      }
      if (tab === 'thought') {
        if (!thoughtContent.trim()) throw new Error('Write a thought first.');
        return apiFetch('/api/thoughts', {
          method: 'POST',
          body: JSON.stringify({ content: thoughtContent.trim(), type: thoughtType }),
        });
      }
      if (!eventTitle.trim()) throw new Error('Enter an event title.');
      return apiFetch('/api/events', {
        method: 'POST',
        body: JSON.stringify({ title: eventTitle.trim(), organization: eventOrg.trim() || null, category: eventCategory, applicationDeadline: eventDeadline || null }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: [tab === 'expense' ? 'transactions' : `${tab}s`] });
      setAmount(''); setMerchant(''); setTargetTitle(''); setTargetUnit(''); setTargetDeadline('');
      setThoughtContent(''); setEventTitle(''); setEventOrg(''); setEventDeadline('');
      closeQuickAdd();
    },
    onError: (err: Error) => setError(err.message),
  });

  return (
    <AnimatePresence>
      {open ? (
        <motion.div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeQuickAdd}>
          <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }} onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 pb-safe">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold tracking-[-0.02em]">Quick Capture</h2>
              <button type="button" onClick={closeQuickAdd} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--elevated)] cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-4 gap-1.5 mb-5">
              {TABS.map((t) => (
                <button key={t.id} type="button" onClick={() => { setError(null); openQuickAdd(t.id); }}
                  className={cn('flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium border cursor-pointer',
                    tab === t.id ? t.activeClass : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--elevated)]')}>
                  {t.icon}<span>{t.label}</span>
                </button>
              ))}
            </div>
            <form onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }} className="space-y-3">
              {tab === 'expense' ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    {(['expense', 'income'] as const).map((t) => (
                      <button key={t} type="button" onClick={() => setTxType(t)}
                        className={cn('h-8 rounded-lg text-xs font-medium border capitalize cursor-pointer',
                          txType === t ? 'bg-[var(--elevated)] border-[var(--accent)] text-[var(--text-primary)]' : 'border-[var(--border)] text-[var(--text-secondary)]')}>{t}</button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input type="number" step="0.01" min="0" placeholder="Amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} className="font-mono-nums" required />
                    <select value={expenseCategory} onChange={(e) => setExpenseCategory(e.target.value)} className="h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm">
                      {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <Input placeholder="Merchant (e.g. Zomato, Metro)" value={merchant} onChange={(e) => setMerchant(e.target.value)} required />
                </>
              ) : null}
              {tab === 'target' ? (
                <>
                  <Input placeholder="Target title (e.g. Solve 500 DSA problems)" value={targetTitle} onChange={(e) => setTargetTitle(e.target.value)} required />
                  <div className="grid grid-cols-2 gap-2">
                    <Input type="number" min="1" placeholder="Target value" value={targetValue} onChange={(e) => setTargetValue(e.target.value)} className="font-mono-nums" />
                    <Input placeholder="Unit (problems, books)" value={targetUnit} onChange={(e) => setTargetUnit(e.target.value)} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select value={targetCategory} onChange={(e) => setTargetCategory(e.target.value)} className="h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm">
                      {TARGET_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <Input type="date" value={targetDeadline} onChange={(e) => setTargetDeadline(e.target.value)} className="font-mono-nums" />
                  </div>
                </>
              ) : null}
              {tab === 'thought' ? (
                <>
                  <select value={thoughtType} onChange={(e) => setThoughtType(e.target.value)} className="w-full h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm">
                    {THOUGHT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                  <textarea rows={4} placeholder="Capture a thought, reflection, or idea..." value={thoughtContent} onChange={(e) => setThoughtContent(e.target.value)}
                    className="w-full p-3 rounded-xl bg-[var(--elevated)] border border-[var(--border)] text-sm focus:outline-none focus:border-[var(--accent)] resize-none" required />
                </>
              ) : null}
              {tab === 'event' ? (
                <>
                  <Input placeholder="Event title (e.g. GSoC 2027)" value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} required />
                  <Input placeholder="Organization (e.g. Google Open Source)" value={eventOrg} onChange={(e) => setEventOrg(e.target.value)} />
                  <div className="grid grid-cols-2 gap-2">
                    <select value={eventCategory} onChange={(e) => setEventCategory(e.target.value)} className="h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm">
                      {OPPORTUNITY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <Input type="date" value={eventDeadline} onChange={(e) => setEventDeadline(e.target.value)} className="font-mono-nums" />
                  </div>
                </>
              ) : null}
              {error ? <p className="text-xs text-red-400">{error}</p> : null}
              <div className="flex justify-end gap-2.5 pt-3">
                <Button variant="ghost" onClick={closeQuickAdd}>Cancel</Button>
                <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Saving...' : 'Save to Orbit'}</Button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
