'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { LayoutGrid, List, Pencil, Plus, Target, Trash2, X } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Input } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { TARGET_CATEGORIES } from '@/lib/shared';
import { useUIStore } from '@/stores/uiStore';
import { cn } from '@/lib/utils';

interface TargetItem {
  id: string;
  title: string;
  category: string;
  status: string;
  currentValue: number;
  targetValue: number;
  unit: string | null;
  deadline: string | null;
}

export default function TargetsPage() {
  const queryClient = useQueryClient();
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const { data = [], isLoading } = useQuery<TargetItem[]>({
    queryKey: ['targets'],
    queryFn: () => apiFetch('/api/targets'),
  });

  const [viewMode, setViewMode] = useState<'compact' | 'grid'>('compact');
  const [editing, setEditing] = useState<TargetItem | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>(TARGET_CATEGORIES[0]);
  const [currentValue, setCurrentValue] = useState('0');
  const [targetValue, setTargetValue] = useState('100');
  const [unit, setUnit] = useState('');
  const [deadline, setDeadline] = useState('');

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      apiFetch(`/api/targets/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['targets'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setEditing(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/targets/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['targets'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const startEdit = (t: TargetItem) => {
    setEditing(t);
    setTitle(t.title);
    setCategory(t.category);
    setCurrentValue(String(t.currentValue));
    setTargetValue(String(t.targetValue));
    setUnit(t.unit ?? '');
    setDeadline(t.deadline?.slice(0, 10) ?? '');
  };

  const completedCount = data.filter((t) => t.targetValue > 0 && t.currentValue >= t.targetValue).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2.5">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em]">Targets</h1>
          <p className="text-xs text-[var(--text-secondary)] font-mono-nums">
            {data.length} total · {completedCount} completed
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex p-0.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() => setViewMode('compact')}
              className={cn(
                'h-8 w-8 rounded-[10px] flex items-center justify-center transition-colors cursor-pointer',
                viewMode === 'compact' ? 'bg-[var(--elevated)] text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
              )}
              aria-label="Compact list view"
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={cn(
                'h-8 w-8 rounded-[10px] flex items-center justify-center transition-colors cursor-pointer',
                viewMode === 'grid' ? 'bg-[var(--elevated)] text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
              )}
              aria-label="Grid view"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          </div>
          <Button size="sm" onClick={() => openQuickAdd('target')}>
            <Plus className="h-4 w-4" /> New
          </Button>
        </div>
      </div>

      {!isLoading && data.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Target className="h-5 w-5 text-violet-400" />}
            title="No targets created yet"
            description="Create numerical goals, milestones, or recurring habits."
            action={<Button onClick={() => openQuickAdd('target')}><Plus className="h-4 w-4" /> Create Target</Button>}
          />
        </Card>
      ) : viewMode === 'compact' ? (
        <Card className="overflow-hidden">
          <div className="divide-y divide-[var(--border)]">
            {data.map((t) => {
              const pct = t.targetValue > 0 ? Math.min(100, Math.round((t.currentValue / t.targetValue) * 100)) : 0;
              return (
                <div key={t.id} className="px-3.5 py-2.5 sm:px-4 sm:py-3 space-y-2 hover:bg-[var(--elevated)]/30 transition-colors">
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] sm:text-sm font-medium truncate leading-tight">{t.title}</p>
                      <p className="text-[11px] text-[var(--text-muted)] font-mono-nums truncate mt-0.5">
                        {t.currentValue}/{t.targetValue} {t.unit ?? ''} · {t.category}
                        {t.deadline ? ` · ${t.deadline.slice(0, 10)}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge tone={pct >= 100 ? 'emerald' : 'violet'} className="font-mono-nums px-1.5 py-0.5 text-[10px]">
                        {pct}%
                      </Badge>
                      <button
                        type="button"
                        onClick={() => updateMutation.mutate({ id: t.id, body: { currentValue: t.currentValue + 1 } })}
                        className="h-7 px-2 rounded-lg bg-[var(--elevated)] border border-[var(--border)] hover:border-violet-500/40 text-[11px] font-mono-nums font-medium cursor-pointer active:scale-95 transition-all"
                        aria-label="Increment progress by 1"
                      >
                        +1
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(t)}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--elevated)] cursor-pointer transition-colors"
                        aria-label="Edit target"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteMutation.mutate(t.id)}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-red-400 hover:bg-red-500/10 cursor-pointer transition-colors"
                        aria-label="Delete target"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="h-1 w-full rounded-full bg-[var(--elevated)] overflow-hidden">
                    <div
                      className={cn('h-full rounded-full transition-all duration-300', pct >= 100 ? 'bg-emerald-500' : 'bg-violet-500')}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4">
          {data.map((t) => {
            const pct = t.targetValue > 0 ? Math.min(100, Math.round((t.currentValue / t.targetValue) * 100)) : 0;
            return (
              <Card key={t.id} className="p-3.5 sm:p-4 card-interactive flex flex-col justify-between gap-2.5">
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-1.5">
                    <p className="text-[13px] font-medium line-clamp-2 leading-snug">{t.title}</p>
                    <Badge tone={pct >= 100 ? 'emerald' : 'violet'} className="font-mono-nums px-1.5 text-[10px] shrink-0">
                      {pct}%
                    </Badge>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] font-mono-nums truncate">
                    {t.currentValue}/{t.targetValue} {t.unit ?? ''}
                  </p>
                  <div className="h-1.5 w-full rounded-full bg-[var(--elevated)] overflow-hidden">
                    <div className={cn('h-full rounded-full transition-all', pct >= 100 ? 'bg-emerald-500' : 'bg-violet-500')} style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1.5 border-t border-[var(--border)]/60">
                  <button
                    type="button"
                    onClick={() => updateMutation.mutate({ id: t.id, body: { currentValue: t.currentValue + 1 } })}
                    className="h-7 px-2 rounded-lg bg-[var(--elevated)] border border-[var(--border)] text-[11px] font-mono-nums font-medium cursor-pointer active:scale-95"
                  >
                    +1
                  </button>
                  <div className="flex items-center gap-0.5">
                    <button type="button" onClick={() => startEdit(t)} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer" aria-label="Edit target">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={() => deleteMutation.mutate(t.id)} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-red-400 cursor-pointer" aria-label="Delete target">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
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
                <h2 className="text-base font-semibold">Edit Target</h2>
                <button type="button" onClick={() => setEditing(null)} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--elevated)] cursor-pointer"><X className="h-4 w-4" /></button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  updateMutation.mutate({
                    id: editing.id,
                    body: {
                      title: title.trim(),
                      category,
                      currentValue: Number(currentValue) || 0,
                      targetValue: Number(targetValue) || 100,
                      unit: unit.trim() || null,
                      deadline: deadline || null,
                    },
                  });
                }}
                className="space-y-3"
              >
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" required />
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-[var(--text-muted)] space-y-1">
                    <span>Current</span>
                    <Input type="number" step="any" value={currentValue} onChange={(e) => setCurrentValue(e.target.value)} className="font-mono-nums" />
                  </label>
                  <label className="text-[11px] text-[var(--text-muted)] space-y-1">
                    <span>Target</span>
                    <Input type="number" step="any" value={targetValue} onChange={(e) => setTargetValue(e.target.value)} className="font-mono-nums" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm">
                    {TARGET_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="Unit" />
                </div>
                <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="font-mono-nums" />
                <div className="flex justify-end gap-2.5 pt-2">
                  <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  <Button type="submit" disabled={updateMutation.isPending}>{updateMutation.isPending ? 'Saving...' : 'Save Changes'}</Button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
