'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { NotebookPen, Pencil, Pin, Plus, Trash2, X } from 'lucide-react';
import { Badge, Button, Card, EmptyState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { THOUGHT_TYPES, formatDisplayDate } from '@/lib/shared';
import { useUIStore } from '@/stores/uiStore';
import { cn } from '@/lib/utils';

interface ThoughtItem {
  id: string;
  content: string;
  type: string;
  isPinned?: boolean;
  createdAt: string;
}

export default function ThoughtsPage() {
  const queryClient = useQueryClient();
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const { data = [], isLoading } = useQuery<ThoughtItem[]>({
    queryKey: ['thoughts'],
    queryFn: () => apiFetch('/api/thoughts'),
  });

  const [editing, setEditing] = useState<ThoughtItem | null>(null);
  const [content, setContent] = useState('');
  const [type, setType] = useState('quick_note');

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      apiFetch(`/api/thoughts/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['thoughts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setEditing(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/thoughts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['thoughts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const startEdit = (th: ThoughtItem) => {
    setEditing(th);
    setContent(th.content);
    setType(th.type);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em]">Thoughts</h1>
          <p className="text-sm text-[var(--text-secondary)]">Private journal, notes, ideas &amp; reflections.</p>
        </div>
        <Button size="sm" onClick={() => openQuickAdd('thought')}>
          <Plus className="h-4 w-4" /> Write Thought
        </Button>
      </div>

      {!isLoading && data.length === 0 ? (
        <Card>
          <EmptyState
            icon={<NotebookPen className="h-5 w-5 text-amber-400" />}
            title="Your journal is waiting"
            description="Capture private thoughts and ideas."
            action={<Button onClick={() => openQuickAdd('thought')}><Plus className="h-4 w-4" /> Write Thought</Button>}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.map((th) => (
            <Card key={th.id} className={cn('p-5 card-interactive flex flex-col justify-between gap-3', th.isPinned && 'border-amber-500/35')}>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="amber" className="capitalize">{String(th.type).replace('_', ' ')}</Badge>
                  <span className="text-[11px] font-mono-nums text-[var(--text-muted)]">
                    {formatDisplayDate(th.createdAt, 'Asia/Kolkata', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                </div>
                <p className="text-sm whitespace-pre-wrap leading-relaxed">{th.content}</p>
              </div>
              <div className="flex items-center justify-end gap-1 pt-2 border-t border-[var(--border)]/60">
                <button
                  type="button"
                  onClick={() => updateMutation.mutate({ id: th.id, body: { isPinned: !th.isPinned } })}
                  className={cn(
                    'p-2 rounded-lg cursor-pointer transition-colors',
                    th.isPinned ? 'text-amber-400 bg-amber-500/12' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--elevated)]'
                  )}
                  aria-label="Pin thought"
                >
                  <Pin className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(th)}
                  className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--elevated)] cursor-pointer transition-colors"
                  aria-label="Edit thought"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => deleteMutation.mutate(th.id)}
                  className="p-2 rounded-lg text-[var(--text-muted)] hover:text-red-400 hover:bg-red-500/10 cursor-pointer transition-colors"
                  aria-label="Delete thought"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </Card>
          ))}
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
              className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 pb-safe space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Edit Thought</h2>
                <button type="button" onClick={() => setEditing(null)} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--elevated)] cursor-pointer"><X className="h-4 w-4" /></button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  updateMutation.mutate({ id: editing.id, body: { content: content.trim(), type } });
                }}
                className="space-y-3"
              >
                <select value={type} onChange={(e) => setType(e.target.value)} className="w-full h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm">
                  {THOUGHT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
                <textarea
                  rows={5}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="w-full p-3 rounded-xl bg-[var(--elevated)] border border-[var(--border)] text-sm focus:outline-none focus:border-[var(--accent)] resize-none"
                  required
                />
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
