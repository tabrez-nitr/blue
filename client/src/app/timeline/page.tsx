'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CalendarClock,
  CalendarDays,
  ExternalLink,
  List,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Badge, Button, Card, EmptyState, Input, Skeleton } from '@/components/ui/primitives';
import { TimelineCalendar } from '@/components/TimelineCalendar';
import { apiFetch } from '@/lib/api';
import { OPPORTUNITY_CATEGORIES, formatDisplayDate } from '@/lib/shared';
import { cn } from '@/lib/utils';

interface TimelineEvent {
  id: string;
  title: string;
  organization: string | null;
  category: string;
  applicationDeadline: string | null;
  eventStartDate: string | null;
  status: string;
  isTentative: boolean;
  officialUrl: string | null;
  notes: string | null;
}

const STATUSES = [
  'all',
  'interested',
  'preparing',
  'applied',
  'shortlisted',
  'selected',
  'completed',
] as const;

const STATUS_DOT: Record<string, string> = {
  interested: 'bg-zinc-400',
  preparing: 'bg-blue-400 ring-4 ring-blue-500/15',
  applied: 'bg-violet-400 ring-4 ring-violet-500/15',
  shortlisted: 'bg-amber-400 ring-4 ring-amber-500/15',
  selected: 'bg-emerald-400 ring-4 ring-emerald-500/15',
  completed: 'bg-emerald-500',
  rejected: 'bg-red-400',
  missed: 'bg-red-500/60',
};

function getDaysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const target = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (Number.isNaN(target.getTime())) return null;
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

function getMonthHeading(dateStr: string | null): string {
  if (!dateStr) return 'Unscheduled';
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return 'Unscheduled';
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(d);
}

export default function TimelinePage() {
  const queryClient = useQueryClient();
  const [viewMode, setViewMode] = useState<'timeline' | 'calendar'>('timeline');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [editing, setEditing] = useState<TimelineEvent | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  // Modal form state
  const [title, setTitle] = useState('');
  const [organization, setOrganization] = useState('');
  const [category, setCategory] = useState<string>(OPPORTUNITY_CATEGORIES[0]);
  const [applicationDeadline, setApplicationDeadline] = useState('');
  const [eventStartDate, setEventStartDate] = useState('');
  const [status, setStatus] = useState('interested');
  const [isTentative, setIsTentative] = useState(false);
  const [officialUrl, setOfficialUrl] = useState('');
  const [notes, setNotes] = useState('');

  const { data: events = [], isLoading } = useQuery<TimelineEvent[]>({
    queryKey: ['events'],
    queryFn: () => apiFetch('/api/events'),
  });

  const seedMutation = useMutation({
    mutationFn: () => apiFetch<{ added: number }>('/api/events/seed-2027', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        title: title.trim(),
        organization: organization.trim() || null,
        category,
        applicationDeadline: applicationDeadline || null,
        eventStartDate: eventStartDate || null,
        status,
        isTentative,
        officialUrl: officialUrl.trim() || null,
        notes: notes.trim() || null,
      };
      if (editing) {
        return apiFetch(`/api/events/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/api/events', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setModalOpen(false);
      setEditing(null);
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: string }) =>
      apiFetch(`/api/events/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/events/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const openCreateModal = (presetDate = '') => {
    setEditing(null);
    setTitle('');
    setOrganization('');
    setCategory(OPPORTUNITY_CATEGORIES[0]);
    setApplicationDeadline(presetDate);
    setEventStartDate('');
    setStatus('interested');
    setIsTentative(false);
    setOfficialUrl('');
    setNotes('');
    setModalOpen(true);
  };

  const openEditModal = (ev: TimelineEvent) => {
    setEditing(ev);
    setTitle(ev.title);
    setOrganization(ev.organization ?? '');
    setCategory(ev.category);
    setApplicationDeadline(ev.applicationDeadline?.slice(0, 10) ?? '');
    setEventStartDate(ev.eventStartDate?.slice(0, 10) ?? '');
    setStatus(ev.status);
    setIsTentative(ev.isTentative);
    setOfficialUrl(ev.officialUrl ?? '');
    setNotes(ev.notes ?? '');
    setModalOpen(true);
  };

  const grouped = useMemo(() => {
    const filtered = events.filter((ev) => statusFilter === 'all' || ev.status === statusFilter);
    const map = new Map<string, TimelineEvent[]>();
    for (const ev of filtered) {
      const key = getMonthHeading(ev.applicationDeadline ?? ev.eventStartDate);
      const list = map.get(key) ?? [];
      list.push(ev);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [events, statusFilter]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em]">Timeline</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            2027 opportunities, deadlines &amp; preparation roadmap.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex p-0.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={cn(
                'inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-xs font-medium transition-colors cursor-pointer',
                viewMode === 'timeline'
                  ? 'bg-[var(--elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              )}
            >
              <List className="h-3.5 w-3.5" /> Timeline
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={cn(
                'inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-xs font-medium transition-colors cursor-pointer',
                viewMode === 'calendar'
                  ? 'bg-[var(--elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              )}
            >
              <CalendarDays className="h-3.5 w-3.5" /> Calendar
            </button>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => seedMutation.mutate()}
            disabled={seedMutation.isPending}
          >
            <Sparkles className="h-3.5 w-3.5 text-blue-400" />
            {seedMutation.isPending ? 'Loading...' : 'Load 2027 dates'}
          </Button>
          <Button size="sm" onClick={() => openCreateModal()}>
            <Plus className="h-4 w-4" /> Add Opportunity
          </Button>
        </div>
      </div>

      {/* Status Filters */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatusFilter(s)}
            className={cn(
              'px-3 py-1.5 rounded-full text-xs font-medium capitalize border whitespace-nowrap transition-colors cursor-pointer',
              statusFilter === s
                ? 'bg-blue-500/15 text-blue-400 border-blue-500/30'
                : 'bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border)] hover:text-[var(--text-primary)]'
            )}
          >
            {s}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
        </div>
      ) : viewMode === 'calendar' ? (
        <TimelineCalendar
          events={events.filter((ev) => statusFilter === 'all' || ev.status === statusFilter)}
          onSelectEvent={(ev) => openEditModal(ev as TimelineEvent)}
          onAddForDate={(isoDate) => openCreateModal(isoDate)}
        />
      ) : grouped.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CalendarClock className="h-5 w-5 text-blue-400" />}
            title="No opportunities on your timeline"
            description="Load Orbit's curated 2027 open-source & student roadmap (tentative dates) or add your own custom event."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <Button variant="secondary" onClick={() => seedMutation.mutate()}>
                  <Sparkles className="h-4 w-4 text-blue-400" /> Load 2027 dates
                </Button>
                <Button onClick={() => openCreateModal()}>
                  <Plus className="h-4 w-4" /> Add Event
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <div className="space-y-8">
          {grouped.map(([monthLabel, items]) => (
            <section key={monthLabel} className="space-y-3">
              <div className="flex items-center gap-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] font-mono-nums">
                  {monthLabel}
                </h2>
                <div className="flex-1 h-px bg-[var(--border)]" />
              </div>

              <div className="relative pl-6 space-y-3">
                {/* Vertical Timeline Rail */}
                <div className="absolute left-[7px] top-3 bottom-3 w-px bg-[var(--border)]" />

                {items.map((ev) => {
                  const dateRef = ev.applicationDeadline ?? ev.eventStartDate;
                  const days = getDaysUntil(dateRef);
                  return (
                    <div key={ev.id} className="relative">
                      <span
                        className={cn(
                          'absolute -left-[22px] top-5 h-3 w-3 rounded-full border-2 border-[var(--bg)]',
                          STATUS_DOT[ev.status] ?? 'bg-blue-400'
                        )}
                      />

                      <Card className="p-4 sm:p-5 card-interactive space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm sm:text-[15px] font-medium text-[var(--text-primary)]">
                                {ev.title}
                              </h3>
                              {ev.isTentative ? (
                                <Badge tone="amber">Tentative</Badge>
                              ) : (
                                <Badge tone="emerald">Confirmed</Badge>
                              )}
                            </div>
                            <p className="text-xs text-[var(--text-muted)] mt-0.5">
                              {ev.organization ?? ev.category}
                              {dateRef
                                ? ` · Due ${formatDisplayDate(`${dateRef.slice(0, 10)}T00:00:00`, 'Asia/Kolkata', {
                                    day: 'numeric',
                                    month: 'short',
                                    year: 'numeric',
                                  })}`
                                : ''}
                            </p>
                          </div>

                          <Badge
                            tone={
                              days === null
                                ? 'default'
                                : days <= 3
                                ? 'red'
                                : days <= 14
                                ? 'amber'
                                : 'blue'
                            }
                            className="font-mono-nums shrink-0"
                          >
                            {days === null
                              ? 'TBD'
                              : days < 0
                              ? `${Math.abs(days)}d ago`
                              : days === 0
                              ? 'Today'
                              : `${days}d left`}
                          </Badge>
                        </div>

                        {ev.notes ? (
                          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                            {ev.notes}
                          </p>
                        ) : null}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border)]/60">
                          <div className="flex items-center gap-2">
                            <select
                              value={ev.status}
                              onChange={(e) =>
                                updateStatusMutation.mutate({
                                  id: ev.id,
                                  nextStatus: e.target.value,
                                })
                              }
                              className="h-7 px-2 rounded-lg bg-[var(--elevated)] border border-[var(--border)] text-[11px] font-medium capitalize text-[var(--text-primary)] cursor-pointer"
                            >
                              {STATUSES.filter((s) => s !== 'all').map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                              <option value="rejected">rejected</option>
                              <option value="missed">missed</option>
                            </select>

                            {ev.officialUrl ? (
                              <a
                                href={ev.officialUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:underline"
                              >
                                Official site <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : null}
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditModal(ev)}
                              className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--elevated)] cursor-pointer transition-colors"
                              aria-label="Edit event"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteMutation.mutate(ev.id)}
                              className="p-2 rounded-lg text-[var(--text-muted)] hover:text-red-400 hover:bg-red-500/10 cursor-pointer transition-colors"
                              aria-label="Delete event"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </Card>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Add / Edit Modal */}
      <AnimatePresence>
        {modalOpen ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setModalOpen(false)}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs"
          >
            <motion.div
              initial={{ y: 36, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 36, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 pb-safe max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold tracking-[-0.02em]">
                  {editing ? 'Edit Opportunity' : 'Add Opportunity'}
                </h2>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--elevated)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (title.trim()) saveMutation.mutate();
                }}
                className="space-y-3"
              >
                <Input
                  placeholder="Title (e.g. GSoC 2027 Proposal Deadline)"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    placeholder="Organization"
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                  />
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm"
                  >
                    {OPPORTUNITY_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-[11px] text-[var(--text-muted)]">
                    <span>Application Deadline</span>
                    <Input
                      type="date"
                      value={applicationDeadline}
                      onChange={(e) => setApplicationDeadline(e.target.value)}
                      className="font-mono-nums"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] text-[var(--text-muted)]">
                    <span>Event Start Date</span>
                    <Input
                      type="date"
                      value={eventStartDate}
                      onChange={(e) => setEventStartDate(e.target.value)}
                      className="font-mono-nums"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm capitalize"
                  >
                    {STATUSES.filter((s) => s !== 'all').map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                    <option value="rejected">rejected</option>
                    <option value="missed">missed</option>
                  </select>
                  <label className="flex items-center gap-2 px-3 h-9 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isTentative}
                      onChange={(e) => setIsTentative(e.target.checked)}
                      className="accent-amber-500"
                    />
                    <span>Tentative date</span>
                  </label>
                </div>

                <Input
                  type="url"
                  placeholder="Official website URL (optional)"
                  value={officialUrl}
                  onChange={(e) => setOfficialUrl(e.target.value)}
                />

                <textarea
                  rows={3}
                  placeholder="Preparation notes, eligibility, or links..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full p-3 rounded-xl bg-[var(--elevated)] border border-[var(--border)] text-sm focus:outline-none focus:border-[var(--accent)] resize-none"
                />

                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={saveMutation.isPending}>
                    {saveMutation.isPending ? 'Saving...' : editing ? 'Save Changes' : 'Add to Timeline'}
                  </Button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.div>
  );
}
