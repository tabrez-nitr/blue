'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3, Bell, CalendarClock, Eye, EyeOff, Home, Moon,
  NotebookPen, Plus, Search, Settings, Sun, Target, Wallet,
} from 'lucide-react';
import { useUIStore } from '@/stores/uiStore';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  keywords?: string;
  icon: React.ReactNode;
  action: () => void;
}

export function CommandPalette() {
  const router = useRouter();
  const open = useUIStore((s) => s.commandPaletteOpen);
  const setOpen = useUIStore((s) => s.setCommandPaletteOpen);
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const toggleTheme = useUIStore((s) => s.toggleTheme);
  const theme = useUIStore((s) => s.theme);
  const hideFinancials = useUIStore((s) => s.hideFinancials);
  const toggleHideFinancials = useUIStore((s) => s.toggleHideFinancials);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  const items = useMemo<CommandItem[]>(
    () => [
      { id: 'add-expense', group: 'Quick Actions', label: 'Add expense', keywords: 'transaction upi inr', icon: <Plus className="h-4 w-4 text-emerald-400" />, action: () => { setOpen(false); openQuickAdd('expense'); } },
      { id: 'add-target', group: 'Quick Actions', label: 'Create target', keywords: 'goal habit', icon: <Plus className="h-4 w-4 text-violet-400" />, action: () => { setOpen(false); openQuickAdd('target'); } },
      { id: 'write-thought', group: 'Quick Actions', label: 'Write thought', keywords: 'journal note', icon: <Plus className="h-4 w-4 text-amber-400" />, action: () => { setOpen(false); openQuickAdd('thought'); } },
      { id: 'add-event', group: 'Quick Actions', label: 'Add opportunity / event', keywords: 'gsoc lfx timeline', icon: <Plus className="h-4 w-4 text-blue-400" />, action: () => { setOpen(false); openQuickAdd('event'); } },
      { id: 'nav-home', group: 'Navigate', label: 'Home Dashboard', icon: <Home className="h-4 w-4" />, action: () => { setOpen(false); router.push('/'); } },
      { id: 'nav-targets', group: 'Navigate', label: 'Targets', icon: <Target className="h-4 w-4 text-violet-400" />, action: () => { setOpen(false); router.push('/targets'); } },
      { id: 'nav-expenses', group: 'Navigate', label: 'Expense Tracker', icon: <Wallet className="h-4 w-4 text-emerald-400" />, action: () => { setOpen(false); router.push('/expenses'); } },
      { id: 'nav-timeline', group: 'Navigate', label: 'Timeline', icon: <CalendarClock className="h-4 w-4 text-blue-400" />, action: () => { setOpen(false); router.push('/timeline'); } },
      { id: 'nav-thoughts', group: 'Navigate', label: 'Thoughts', icon: <NotebookPen className="h-4 w-4 text-amber-400" />, action: () => { setOpen(false); router.push('/thoughts'); } },
      { id: 'nav-insights', group: 'Navigate', label: 'Insights', icon: <BarChart3 className="h-4 w-4" />, action: () => { setOpen(false); router.push('/insights'); } },
      { id: 'nav-notifications', group: 'Navigate', label: 'Notifications', icon: <Bell className="h-4 w-4" />, action: () => { setOpen(false); router.push('/notifications'); } },
      { id: 'nav-settings', group: 'Navigate', label: 'Settings', icon: <Settings className="h-4 w-4" />, action: () => { setOpen(false); router.push('/settings'); } },
      { id: 'toggle-theme', group: 'Preferences', label: `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`, icon: theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />, action: () => { toggleTheme(); setOpen(false); } },
      { id: 'toggle-privacy', group: 'Preferences', label: hideFinancials ? 'Show financial amounts' : 'Hide financial amounts', icon: hideFinancials ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />, action: () => { toggleHideFinancials(); setOpen(false); } },
    ],
    [hideFinancials, openQuickAdd, router, setOpen, theme, toggleHideFinancials, toggleTheme]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) => i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q) || (i.keywords?.includes(q) ?? false));
  }, [items, query]);

  useEffect(() => { setSelectedIndex(0); }, [query, open]);
  useEffect(() => { if (!open) setQuery(''); }, [open]);

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/60 backdrop-blur-xs"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onClick={() => setOpen(false)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ duration: 0.15 }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIndex((i) => Math.min(i + 1, Math.max(0, filtered.length - 1))); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIndex((i) => Math.max(i - 1, 0)); }
              else if (e.key === 'Enter' && filtered[selectedIndex]) { e.preventDefault(); filtered[selectedIndex].action(); }
            }}
            className="w-full max-w-lg rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-2xl overflow-hidden"
            role="dialog" aria-label="Command palette"
          >
            <div className="flex items-center gap-3 px-4 h-12 border-b border-[var(--border)]">
              <Search className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type a command or search Orbit..." className="w-full bg-transparent text-sm focus:outline-none placeholder:text-[var(--text-muted)]" />
              <kbd className="hidden sm:inline-flex px-1.5 py-0.5 text-[10px] font-mono-nums text-[var(--text-muted)] bg-[var(--elevated)] border border-[var(--border)] rounded">ESC</kbd>
            </div>
            <div className="max-h-[360px] overflow-y-auto p-2">
              {filtered.length === 0 ? (
                <p className="py-8 text-center text-sm text-[var(--text-muted)]">No matching commands.</p>
              ) : filtered.map((item, idx) => (
                <button key={item.id} type="button" onClick={item.action} onMouseEnter={() => setSelectedIndex(idx)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left text-sm cursor-pointer ${idx === selectedIndex ? 'bg-[var(--elevated)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:bg-[var(--elevated)]/60'}`}>
                  <span className="flex items-center gap-3">{item.icon}<span>{item.label}</span></span>
                  <span className="text-[11px] text-[var(--text-muted)]">{item.group}</span>
                </button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
