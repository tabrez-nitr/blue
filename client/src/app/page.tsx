'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import {
  ArrowRight, CalendarClock, Check, CheckCircle2, Circle, Eye, EyeOff,
  NotebookPen, Plus, Send, Target, Trash2, Wallet,
} from 'lucide-react';
import { useOrbit } from '@/components/Providers';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, EmptyState, Input, Skeleton } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { getDashboardCache, saveDashboardCache } from '@/lib/db';
import { useUIStore } from '@/stores/uiStore';
import {
  DEFAULT_DASHBOARD_LAYOUT,
  formatINR,
  type DashboardResponseDTO,
  type DashboardWidgetId,
} from '@/lib/shared';
import { cn } from '@/lib/utils';

export default function HomePage() {
  const { user, settings, updateSettings } = useOrbit();
  const queryClient = useQueryClient();
  const hideFinancials = useUIStore((s) => s.hideFinancials);
  const toggleHideFinancials = useUIStore((s) => s.toggleHideFinancials);
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);

  const [newPriority, setNewPriority] = useState('');
  const [priorityError, setPriorityError] = useState<string | null>(null);
  const [quickThought, setQuickThought] = useState('');
  const [customizeOpen] = useState(false);

  const dashboardQuery = useQuery<DashboardResponseDTO>({
    queryKey: ['dashboard'],
    queryFn: async () => {
      try {
        const data = await apiFetch<DashboardResponseDTO>('/api/dashboard');
        await saveDashboardCache(data);
        return data;
      } catch (err) {
        const cached = await getDashboardCache();
        if (cached) return cached;
        throw err;
      }
    },
    staleTime: 30_000,
  });

  const addPriority = useMutation({
    mutationFn: (title: string) => apiFetch('/api/priorities', { method: 'POST', body: JSON.stringify({ title }) }),
    onSuccess: () => {
      setNewPriority('');
      setPriorityError(null);
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => setPriorityError(err.message),
  });
  const togglePriority = useMutation({
    mutationFn: ({ id, completed }: { id: string; completed: boolean }) => apiFetch(`/api/priorities/${id}`, { method: 'PATCH', body: JSON.stringify({ completed }) }),
    onMutate: async ({ id, completed }) => {
      setPriorityError(null);
      await queryClient.cancelQueries({ queryKey: ['dashboard'] });
      const prev = queryClient.getQueryData<DashboardResponseDTO>(['dashboard']);
      if (prev) {
        queryClient.setQueryData<DashboardResponseDTO>(['dashboard'], {
          ...prev,
          priorities: prev.priorities.map((p) => (p.id === id ? { ...p, completed } : p)),
        });
      }
      return { prev };
    },
    onError: (err: Error, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['dashboard'], ctx.prev);
      setPriorityError(err.message);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
  });
  const deletePriority = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/priorities/${id}`, { method: 'DELETE' }),
    onMutate: async (id) => {
      setPriorityError(null);
      await queryClient.cancelQueries({ queryKey: ['dashboard'] });
      const prev = queryClient.getQueryData<DashboardResponseDTO>(['dashboard']);
      if (prev) {
        queryClient.setQueryData<DashboardResponseDTO>(['dashboard'], {
          ...prev,
          priorities: prev.priorities.filter((p) => p.id !== id),
        });
      }
      return { prev };
    },
    onError: (err: Error, _id, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['dashboard'], ctx.prev);
      setPriorityError(err.message);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
  });
  const saveThought = useMutation({
    mutationFn: (content: string) => apiFetch('/api/thoughts', { method: 'POST', body: JSON.stringify({ content, type: 'quick_note' }) }),
    onSuccess: () => { setQuickThought(''); queryClient.invalidateQueries({ queryKey: ['dashboard'] }); },
  });

  const layout = useMemo(() => {
    const raw = settings.dashboardLayout?.length ? settings.dashboardLayout : DEFAULT_DASHBOARD_LAYOUT;
    return [...raw].sort((a, b) => a.order - b.order);
  }, [settings.dashboardLayout]);

  const isVisible = (id: DashboardWidgetId) => layout.find((w) => w.id === id)?.visible ?? true;
  const toggleWidget = (id: DashboardWidgetId) => {
    updateSettings({ dashboardLayout: layout.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)) });
  };

  if (!user) return null;
  const data = dashboardQuery.data;

  if (dashboardQuery.isLoading && !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-64" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Skeleton className="h-44 lg:col-span-2 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-64 lg:col-span-2 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      </div>
    );
  }

  const yp = data?.yearProgress;

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="space-y-6">
      {customizeOpen ? (
        <Card className="p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-medium">Show or hide dashboard widgets</p>
            <button type="button" onClick={() => updateSettings({ showYearDotGrid: !settings.showYearDotGrid })} className="text-xs text-[var(--accent)] hover:underline cursor-pointer">
              {settings.showYearDotGrid ? 'Hide dot grid' : 'Show dot grid'}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {layout.map((w) => (
              <button key={w.id} type="button" onClick={() => toggleWidget(w.id)}
                className={cn('px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 cursor-pointer',
                  w.visible ? 'bg-violet-500/12 text-violet-400 border-violet-500/30' : 'bg-[var(--elevated)] text-[var(--text-muted)] border-[var(--border)]')}>
                {w.visible ? <Check className="h-3 w-3" /> : null}{w.label}
              </button>
            ))}
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {isVisible('year_progress') && yp ? (
          <Card className={cn(isVisible('today_focus') ? 'lg:col-span-7' : 'lg:col-span-12')}>
            <CardHeader>
              <div className="flex items-center gap-2"><CardTitle>{yp.year} Progress</CardTitle><Badge tone="violet" className="font-mono-nums">{yp.percentage.toFixed(1)}%</Badge></div>
              <span className="text-xs text-[var(--text-secondary)] font-mono-nums">{yp.daysElapsed} elapsed · {yp.daysRemaining} left</span>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="h-2 w-full rounded-full bg-[var(--elevated)] overflow-hidden">
                <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(yp.percentage, 0.5)}%` }} />
              </div>
              {settings.showYearDotGrid ? (
                <div className="flex flex-wrap gap-[3px] pt-1">
                  {Array.from({ length: yp.totalDays }, (_, idx) => {
                    const day = idx + 1;
                    return <span key={day} title={`Day ${day} of ${yp.year}`} className={cn('h-[6px] w-[6px] rounded-[2px]', day === yp.daysElapsed ? 'bg-violet-400 ring-2 ring-violet-400/40' : day < yp.daysElapsed ? 'bg-violet-500/75' : 'bg-[var(--elevated)]')} />;
                  })}
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {isVisible('today_focus') ? (
          <Card className={cn(isVisible('year_progress') ? 'lg:col-span-5' : 'lg:col-span-12')}>
            <CardHeader>
              <CardTitle>Today&apos;s Focus</CardTitle>
              <span className="text-xs text-[var(--text-muted)] font-mono-nums">{data?.priorities.filter((p) => p.completed).length ?? 0}/3</span>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {data && data.priorities.length > 0 ? (
                <ul className="space-y-2">
                  {data.priorities.map((p) => (
                    <li key={p.id} className="group flex items-center gap-2.5 p-2.5 rounded-xl bg-[var(--elevated)]/60 border border-[var(--border)]">
                      <button
                        type="button"
                        onClick={() => togglePriority.mutate({ id: p.id, completed: !p.completed })}
                        className="p-0.5 text-[var(--text-muted)] hover:text-violet-400 cursor-pointer shrink-0 transition-transform active:scale-90"
                        aria-label={p.completed ? 'Mark incomplete' : 'Mark complete'}
                      >
                        {p.completed ? <CheckCircle2 className="h-5 w-5 text-violet-400" /> : <Circle className="h-5 w-5" />}
                      </button>
                      <span className={cn('flex-1 text-sm leading-snug', p.completed && 'line-through text-[var(--text-muted)]')}>{p.title}</span>
                      <button
                        type="button"
                        onClick={() => deletePriority.mutate(p.id)}
                        className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 p-1.5 rounded-lg text-[var(--text-muted)] hover:text-red-400 hover:bg-red-500/10 cursor-pointer transition-all shrink-0"
                        aria-label="Delete priority"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-xs text-[var(--text-muted)] py-2">Pick up to 3 high-impact priorities for today.</p>}
              {(data?.priorities.length ?? 0) < 3 ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (newPriority.trim() && !addPriority.isPending) {
                      addPriority.mutate(newPriority.trim());
                    }
                  }}
                  className="flex items-center gap-2 pt-1"
                >
                  <Input
                    value={newPriority}
                    onChange={(e) => {
                      setNewPriority(e.target.value);
                      if (priorityError) setPriorityError(null);
                    }}
                    placeholder="Add a priority..."
                    maxLength={140}
                  />
                  <Button
                    type="submit"
                    size="icon"
                    variant="secondary"
                    disabled={!newPriority.trim() || addPriority.isPending}
                    aria-label="Add priority"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </form>
              ) : null}
              {priorityError ? (
                <p className="text-xs text-red-400 pt-0.5">{priorityError}</p>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {isVisible('financial_overview') && data ? (
          <Card className="lg:col-span-7">
            <CardHeader>
              <div className="flex items-center gap-2"><Wallet className="h-4 w-4 text-emerald-400" /><CardTitle>Financial Overview</CardTitle><span className="text-xs text-[var(--text-muted)]">· {data.finance.monthLabel}</span></div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={toggleHideFinancials} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--elevated)] cursor-pointer">{hideFinancials ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}</button>
                <Link href="/expenses" className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1">View <ArrowRight className="h-3 w-3" /></Link>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-[var(--elevated)]/60 border border-[var(--border)]"><p className="text-[11px] text-[var(--text-muted)]">Spent</p><p className="text-base sm:text-lg font-semibold font-mono-nums mt-0.5">{formatINR(data.finance.monthlyExpensesPaise, { hideAmount: hideFinancials })}</p></div>
                <div className="p-3 rounded-xl bg-[var(--elevated)]/60 border border-[var(--border)]"><p className="text-[11px] text-[var(--text-muted)]">Budget Left</p><p className={cn('text-base sm:text-lg font-semibold font-mono-nums mt-0.5', data.finance.remainingBudgetPaise < 0 ? 'text-red-400' : 'text-emerald-400')}>{formatINR(data.finance.remainingBudgetPaise, { hideAmount: hideFinancials })}</p></div>
                <div className="p-3 rounded-xl bg-[var(--elevated)]/60 border border-[var(--border)]"><p className="text-[11px] text-[var(--text-muted)]">Net Savings</p><p className="text-base sm:text-lg font-semibold font-mono-nums mt-0.5">{formatINR(data.finance.savingsPaise, { hideAmount: hideFinancials })}</p></div>
              </div>
              <div className="h-[150px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.finance.spendingTrend} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
                    <defs><linearGradient id="emeraldGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#10B981" stopOpacity={0.28} /><stop offset="95%" stopColor="#10B981" stopOpacity={0} /></linearGradient></defs>
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#71717A' }} interval="preserveStartEnd" />
                    <Tooltip contentStyle={{ backgroundColor: '#18181B', border: '1px solid #27272A', borderRadius: '10px', fontSize: '12px', color: '#FAFAFA' }} formatter={(val: number) => [formatINR(val, { hideAmount: hideFinancials }), 'Spent']} />
                    <Area type="monotone" dataKey="amountPaise" stroke="#10B981" strokeWidth={2} fill="url(#emeraldGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {isVisible('targets_overview') && data ? (
          <Card className="lg:col-span-5">
            <CardHeader>
              <div className="flex items-center gap-2"><Target className="h-4 w-4 text-violet-400" /><CardTitle>Targets Overview</CardTitle></div>
              <Link href="/targets" className="text-xs text-[var(--text-secondary)] flex items-center gap-1">All <ArrowRight className="h-3 w-3" /></Link>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-2.5 rounded-xl bg-[var(--elevated)]/60 border border-[var(--border)]"><p className="text-lg font-semibold font-mono-nums">{data.targets.activeCount}</p><p className="text-[11px] text-[var(--text-muted)]">Active</p></div>
                <div className="p-2.5 rounded-xl bg-[var(--elevated)]/60 border border-[var(--border)]"><p className="text-lg font-semibold font-mono-nums text-emerald-400">{data.targets.completedCount}</p><p className="text-[11px] text-[var(--text-muted)]">Done</p></div>
                <div className="p-2.5 rounded-xl bg-[var(--elevated)]/60 border border-[var(--border)]"><p className="text-lg font-semibold font-mono-nums text-violet-400">{data.targets.overallProgressPct}%</p><p className="text-[11px] text-[var(--text-muted)]">Progress</p></div>
              </div>
              {data.targets.upcomingDeadlines.length > 0 ? (
                <div className="space-y-2.5">
                  {data.targets.upcomingDeadlines.map((t) => (
                    <div key={t.id} className="space-y-1">
                      <div className="flex justify-between text-xs"><span className="font-medium truncate pr-2">{t.title}</span><span className="font-mono-nums text-[var(--text-muted)]">{t.progressPct}%</span></div>
                      <div className="h-1.5 w-full rounded-full bg-[var(--elevated)] overflow-hidden"><div className="h-full rounded-full bg-violet-500" style={{ width: `${t.progressPct}%` }} /></div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon={<Target className="h-4 w-4 text-violet-400" />} title="No targets yet" description="Set your first 2027 milestone like solving 500 DSA problems." action={<Button size="sm" variant="secondary" onClick={() => openQuickAdd('target')}><Plus className="h-3.5 w-3.5" /> Create target</Button>} />
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {isVisible('upcoming_events') && data ? (
          <Card className="lg:col-span-6">
            <CardHeader>
              <div className="flex items-center gap-2"><CalendarClock className="h-4 w-4 text-blue-400" /><CardTitle>Upcoming Events</CardTitle></div>
              <Link href="/timeline" className="text-xs text-[var(--text-secondary)] flex items-center gap-1">Timeline <ArrowRight className="h-3 w-3" /></Link>
            </CardHeader>
            <CardContent>
              {data.upcomingEvents.length > 0 ? (
                <ul className="divide-y divide-[var(--border)]">
                  {data.upcomingEvents.map((ev) => (
                    <li key={ev.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                      <div className="min-w-0"><p className="text-sm font-medium truncate">{ev.title}</p><p className="text-xs text-[var(--text-muted)] truncate">{ev.organization ?? ev.category}</p></div>
                      <Badge tone={ev.urgency === 'critical' ? 'red' : ev.urgency === 'soon' ? 'amber' : 'blue'} className="font-mono-nums">
                        {ev.daysRemaining === null ? 'TBD' : ev.daysRemaining < 0 ? `${Math.abs(ev.daysRemaining)}d ago` : ev.daysRemaining === 0 ? 'Today' : `${ev.daysRemaining}d left`}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={<CalendarClock className="h-4 w-4 text-blue-400" />} title="No opportunities tracked" description="Add GSoC 2027, LFX Mentorship, or hackathons." action={<Button size="sm" variant="secondary" onClick={() => openQuickAdd('event')}><Plus className="h-3.5 w-3.5" /> Add event</Button>} />
              )}
            </CardContent>
          </Card>
        ) : null}

        {isVisible('quick_thoughts') && data ? (
          <Card className="lg:col-span-6">
            <CardHeader>
              <div className="flex items-center gap-2"><NotebookPen className="h-4 w-4 text-amber-400" /><CardTitle>Quick Thoughts</CardTitle></div>
              <Link href="/thoughts" className="text-xs text-[var(--text-secondary)] flex items-center gap-1">Journal <ArrowRight className="h-3 w-3" /></Link>
            </CardHeader>
            <CardContent className="space-y-3">
              <form onSubmit={(e) => { e.preventDefault(); if (quickThought.trim()) saveThought.mutate(quickThought.trim()); }} className="flex items-center gap-2">
                <Input value={quickThought} onChange={(e) => setQuickThought(e.target.value)} placeholder="Capture a quick note or idea..." />
                <Button type="submit" size="icon" variant="secondary" disabled={!quickThought.trim()}><Send className="h-3.5 w-3.5 text-amber-400" /></Button>
              </form>
              {data.recentThoughts.length > 0 ? (
                <ul className="space-y-2 pt-1">
                  {data.recentThoughts.slice(0, 3).map((th) => (
                    <li key={th.id} className="p-2.5 rounded-xl bg-[var(--elevated)]/60 border border-[var(--border)]">
                      <p className="text-xs line-clamp-2 leading-relaxed">{th.content}</p>
                      <p className="text-[10px] text-[var(--text-muted)] font-mono-nums mt-1 capitalize">{th.type.replace('_', ' ')}</p>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-xs text-[var(--text-muted)] py-3 text-center">Your private journal is empty.</p>}
            </CardContent>
          </Card>
        ) : null}
      </div>

      {isVisible('activity_heatmap') && data ? (
        <Card>
          <CardHeader><CardTitle>Activity Heatmap</CardTitle><span className="text-xs text-[var(--text-muted)]">Priorities &amp; thoughts (last 16 weeks)</span></CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-1.5">
              {data.activityHeatmap.map((d) => (
                <div key={d.date} title={`${d.date}: ${d.count}`} className={cn('h-3.5 w-3.5 rounded-[4px]', d.level === 0 ? 'bg-[var(--elevated)]' : d.level === 1 ? 'bg-violet-500/25' : d.level === 2 ? 'bg-violet-500/45' : d.level === 3 ? 'bg-violet-500/70' : 'bg-violet-400')} />
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}
    </motion.div>
  );
}
