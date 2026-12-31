'use client';

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

export interface CalendarEventItem {
  id: string;
  title: string;
  organization: string | null;
  category: string;
  applicationDeadline: string | null;
  eventStartDate: string | null;
  status: string;
  isTentative: boolean;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const STATUS_COLORS: Record<string, string> = {
  interested: 'bg-zinc-400',
  preparing: 'bg-blue-400',
  applied: 'bg-violet-400',
  shortlisted: 'bg-amber-400',
  selected: 'bg-emerald-400',
  completed: 'bg-emerald-500',
  rejected: 'bg-red-400',
  missed: 'bg-red-500/60',
};

function toIsoDate(year: number, monthIdx: number, day: number): string {
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function TimelineCalendar({
  events,
  onSelectEvent,
  onAddForDate,
}: {
  events: CalendarEventItem[];
  onSelectEvent: (ev: CalendarEventItem) => void;
  onAddForDate: (isoDate: string) => void;
}) {
  const [cursor, setCursor] = useState(() => new Date(2027, 1, 1)); // Default Feb 2027 (GSoC/LFX season)
  const [selectedIso, setSelectedIso] = useState<string | null>(null);

  const year = cursor.getFullYear();
  const monthIdx = cursor.getMonth();
  const monthLabel = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(cursor);

  const todayIso = useMemo(() => {
    const now = new Date();
    return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEventItem[]>();
    for (const ev of events) {
      const dateStr = (ev.applicationDeadline ?? ev.eventStartDate)?.slice(0, 10);
      if (!dateStr) continue;
      const list = map.get(dateStr) ?? [];
      list.push(ev);
      map.set(dateStr, list);
    }
    return map;
  }, [events]);

  const cells = useMemo(() => {
    const firstDay = new Date(year, monthIdx, 1);
    const startWeekday = (firstDay.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
    const prevMonthDays = new Date(year, monthIdx, 0).getDate();

    const grid: Array<{ iso: string; day: number; inMonth: boolean }> = [];

    for (let i = startWeekday - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const prevDate = new Date(year, monthIdx - 1, d);
      grid.push({
        iso: toIsoDate(prevDate.getFullYear(), prevDate.getMonth(), d),
        day: d,
        inMonth: false,
      });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      grid.push({ iso: toIsoDate(year, monthIdx, d), day: d, inMonth: true });
    }
    const trailing = (7 - (grid.length % 7)) % 7;
    for (let d = 1; d <= trailing; d++) {
      const nextDate = new Date(year, monthIdx + 1, d);
      grid.push({
        iso: toIsoDate(nextDate.getFullYear(), nextDate.getMonth(), d),
        day: d,
        inMonth: false,
      });
    }
    return grid;
  }, [year, monthIdx]);

  const selectedEvents = selectedIso ? (eventsByDate.get(selectedIso) ?? []) : [];

  return (
    <div className="space-y-4">
      <Card className="p-4 sm:p-5 space-y-4">
        {/* Calendar Header */}
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold tracking-[-0.02em]">{monthLabel}</h2>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                const now = new Date();
                setCursor(new Date(now.getFullYear(), now.getMonth(), 1));
                setSelectedIso(todayIso);
              }}
            >
              Today
            </Button>
            <Button
              size="icon"
              variant="secondary"
              className="h-8 w-8 rounded-lg"
              onClick={() => setCursor(new Date(year, monthIdx - 1, 1))}
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              size="icon"
              variant="secondary"
              className="h-8 w-8 rounded-lg"
              onClick={() => setCursor(new Date(year, monthIdx + 1, 1))}
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Weekday Row */}
        <div className="grid grid-cols-7 gap-1 text-center">
          {WEEKDAYS.map((day) => (
            <div key={day} className="text-[11px] font-medium text-[var(--text-muted)] py-1.5">
              {day}
            </div>
          ))}
        </div>

        {/* Month Grid */}
        <div className="grid grid-cols-7 gap-1">
          {cells.map((cell) => {
            const items = eventsByDate.get(cell.iso) ?? [];
            const isToday = cell.iso === todayIso;
            const isSelected = cell.iso === selectedIso;
            return (
              <button
                key={cell.iso}
                type="button"
                onClick={() => setSelectedIso(cell.iso)}
                className={cn(
                  'relative min-h-[60px] sm:min-h-[78px] p-1.5 rounded-xl border text-left flex flex-col justify-between transition-all cursor-pointer',
                  cell.inMonth
                    ? 'bg-[var(--elevated)]/35 border-[var(--border)]/70 hover:border-[var(--text-muted)]/50'
                    : 'bg-transparent border-transparent opacity-35',
                  isToday && 'ring-1 ring-[var(--accent)]/60 border-[var(--accent)]/50',
                  isSelected && 'bg-violet-500/10 border-violet-500/50'
                )}
              >
                <span
                  className={cn(
                    'text-[11px] font-mono-nums font-medium leading-none',
                    isToday ? 'text-violet-400 font-semibold' : 'text-[var(--text-secondary)]'
                  )}
                >
                  {cell.day}
                </span>

                {items.length > 0 ? (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {items.slice(0, 3).map((ev) => (
                      <span
                        key={ev.id}
                        title={ev.title}
                        className={cn(
                          'h-1.5 w-1.5 sm:h-2 sm:w-2 rounded-full',
                          STATUS_COLORS[ev.status] ?? 'bg-blue-400'
                        )}
                      />
                    ))}
                    {items.length > 3 ? (
                      <span className="text-[9px] font-mono-nums text-[var(--text-muted)]">
                        +{items.length - 3}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Selected Day Panel */}
      {selectedIso ? (
        <Card className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium font-mono-nums">{selectedIso}</p>
              <p className="text-xs text-[var(--text-muted)]">
                {selectedEvents.length} {selectedEvents.length === 1 ? 'event' : 'events'} scheduled
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => onAddForDate(selectedIso)}>
              <Plus className="h-3.5 w-3.5" /> Add on this day
            </Button>
          </div>
          {selectedEvents.length > 0 ? (
            <div className="space-y-2 pt-1">
              {selectedEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => onSelectEvent(ev)}
                  className="w-full text-left p-3 rounded-xl bg-[var(--elevated)]/60 border border-[var(--border)] hover:border-[var(--text-muted)]/50 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{ev.title}</p>
                    <p className="text-xs text-[var(--text-muted)] truncate">{ev.organization ?? ev.category}</p>
                  </div>
                  <Badge tone={ev.isTentative ? 'amber' : 'blue'} className="capitalize shrink-0">
                    {ev.isTentative ? 'Tentative' : ev.status}
                  </Badge>
                </button>
              ))}
            </div>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
