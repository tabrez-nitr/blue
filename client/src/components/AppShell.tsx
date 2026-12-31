'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3, Bell, CalendarClock, ChevronLeft, ChevronRight, Eye, EyeOff, Home, Lock,
  Moon, NotebookPen, Plus, Search, Settings, ShieldCheck, Sun, Target, Wallet, WifiOff,
} from 'lucide-react';
import { OrbitLogo } from './OrbitLogo';
import { CommandPalette } from './CommandPalette';
import { QuickAddSheet } from './QuickAddSheet';
import { InstallPrompt } from './InstallPrompt';
import { PendingExpenseToast } from './PendingExpenseToast';
import { useOrbit } from './Providers';
import { AnimatePresence, motion } from 'framer-motion';
import { Button, Card } from './ui/primitives';
import { apiFetch } from '@/lib/api';
import { useUIStore } from '@/stores/uiStore';
import type { UserDTO } from '@/lib/shared';
import { cn } from '@/lib/utils';

const PRIMARY_NAV = [
  { href: '/', label: 'Home', icon: Home, accent: 'text-[var(--text-primary)]' },
  { href: '/targets', label: 'Targets', icon: Target, accent: 'text-violet-400' },
  { href: '/expenses', label: 'Expenses', icon: Wallet, accent: 'text-emerald-400' },
  { href: '/timeline', label: 'Timeline', icon: CalendarClock, accent: 'text-blue-400' },
  { href: '/thoughts', label: 'Thoughts', icon: NotebookPen, accent: 'text-amber-400' },
];

const SECONDARY_NAV = [
  { href: '/insights', label: 'Insights', icon: BarChart3 },
  { href: '/notifications', label: 'Notifications', icon: Bell },
  { href: '/settings', label: 'Settings', icon: Settings },
];

function LoginView() {
  const { googleEnabled, setAuthenticatedUser } = useOrbit();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body = mode === 'login'
        ? { username: username.trim(), password }
        : { name: name.trim(), username: username.trim(), password };
      const res = await apiFetch<{ user: UserDTO; csrfToken: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAuthenticatedUser(res.user, res.csrfToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach server.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center mb-7">
          <OrbitLogo className="h-11 w-11 mb-4" />
          <h1 className="text-2xl font-semibold tracking-[-0.03em]">Welcome to Orbit</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1.5 leading-relaxed">
            Your private operating system for 2027 goals, finances, opportunities, and thoughts.
          </p>
        </div>

        <Card className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--elevated)] border border-[var(--border)]">
            {(['login', 'register'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setError(null);
                }}
                className={cn(
                  'h-8 rounded-lg text-xs font-medium transition-colors cursor-pointer',
                  mode === m
                    ? 'bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                )}
              >
                {m === 'login' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>

          {error ? (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-400">
              {error}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'register' ? (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]" htmlFor="auth-name">
                  Display name
                </label>
                <input
                  id="auth-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Sam"
                  autoComplete="name"
                  className="w-full h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]" htmlFor="auth-username">
                Username
              </label>
              <input
                id="auth-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="sam"
                autoComplete="username"
                autoCapitalize="none"
                minLength={mode === 'register' ? 3 : 1}
                className="w-full h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm focus:outline-none focus:border-[var(--accent)]"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]" htmlFor="auth-password">
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter your password'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  minLength={mode === 'register' ? 6 : 1}
                  className="w-full h-9 pl-3 pr-9 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm focus:outline-none focus:border-[var(--accent)]"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <Button type="submit" className="w-full h-10 mt-1" disabled={loading}>
              {loading
                ? mode === 'login'
                  ? 'Signing in...'
                  : 'Creating account...'
                : mode === 'login'
                ? 'Sign in'
                : 'Create account'}
            </Button>
          </form>

          {googleEnabled ? (
            <>
              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[var(--border)]" />
                <span className="px-2.5 text-[11px] text-[var(--text-muted)]">or</span>
                <div className="flex-grow border-t border-[var(--border)]" />
              </div>
              <a
                href="/api/auth/google"
                className="w-full h-10 rounded-xl bg-[var(--elevated)] border border-[var(--border)] hover:border-[var(--text-muted)] text-sm font-medium flex items-center justify-center gap-2.5 transition-colors"
              >
                <ShieldCheck className="h-4 w-4 text-violet-400" />
                <span>Continue with Google</span>
              </a>
            </>
          ) : null}

          <div className="pt-2 flex items-center justify-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <Lock className="h-3 w-3" />
            <span>Password hashed with scrypt · HTTP-only session</span>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, authLoading } = useOrbit();
  const collapsed = useUIStore((s) => s.sidebarCollapsed);
  const setCollapsed = useUIStore((s) => s.setSidebarCollapsed);
  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen);
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const theme = useUIStore((s) => s.theme);
  const toggleTheme = useUIStore((s) => s.toggleTheme);
  const isOnline = useUIStore((s) => s.isOnline);

  const { data: notifList = [] } = useQuery<Array<{ isRead?: boolean }>>({
    queryKey: ['notifications'],
    queryFn: () => apiFetch('/api/notifications'),
    enabled: Boolean(user),
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
  const hasUnread = notifList.some((n) => !n.isRead);

  if (authLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[var(--bg)] gap-3">
        <OrbitLogo className="h-10 w-10 animate-pulse" />
        <p className="text-xs text-[var(--text-muted)] font-mono-nums">Loading Orbit...</p>
      </div>
    );
  }

  if (!user) return <LoginView />;

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--text-primary)]">
      <aside className={cn('hidden md:flex flex-col border-r border-[var(--border)] bg-[var(--surface)]/70 sticky top-0 h-screen shrink-0 transition-[width] duration-200', collapsed ? 'w-[68px]' : 'w-[232px]')}>
        <div className="flex items-center justify-between h-14 px-3.5 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <OrbitLogo />
            {!collapsed ? <span className="font-semibold tracking-[-0.025em] text-[15px]">Orbit</span> : null}
          </div>
          <button type="button" onClick={() => setCollapsed(!collapsed)} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--elevated)] cursor-pointer" aria-label="Toggle sidebar">
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <div className="p-2.5">
          <button type="button" onClick={() => setCommandPaletteOpen(true)}
            className={cn('w-full flex items-center gap-2.5 h-9 px-2.5 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer', collapsed && 'justify-center px-0')}>
            <Search className="h-3.5 w-3.5 shrink-0" />
            {!collapsed ? (<><span className="flex-1 text-left">Search...</span><kbd className="font-mono-nums text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)]">⌘K</kbd></>) : null}
          </button>
        </div>

        <nav className="flex-1 px-2.5 py-1 space-y-0.5 overflow-y-auto">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            return (
              <Link key={item.href} href={item.href}
                className={cn('relative flex items-center gap-3 h-9 px-2.5 rounded-[10px] text-[13px] font-medium transition-colors active:scale-[0.97]',
                  active ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--elevated)]/50',
                  collapsed && 'justify-center px-0')}>
                {active ? (
                  <motion.span
                    layoutId="desktop-nav-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] -z-10"
                  />
                ) : null}
                <Icon className={cn('h-4 w-4 shrink-0', active ? item.accent : '')} />
                {!collapsed ? <span>{item.label}</span> : null}
              </Link>
            );
          })}
          <div className="my-3 border-t border-[var(--border)]" />
          {SECONDARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = pathname.startsWith(item.href);
            const showDot = item.href === '/notifications' && hasUnread;
            return (
              <Link key={item.href} href={item.href}
                className={cn('relative flex items-center gap-3 h-9 px-2.5 rounded-[10px] text-[13px] font-medium transition-colors active:scale-[0.97]',
                  active ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--elevated)]/50',
                  collapsed && 'justify-center px-0')}>
                {active ? (
                  <motion.span
                    layoutId="desktop-nav-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] -z-10"
                  />
                ) : null}
                <span className="relative shrink-0">
                  <Icon className="h-4 w-4" />
                  {showDot ? (
                    <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[var(--surface)]" />
                  ) : null}
                </span>
                {!collapsed ? <span>{item.label}</span> : null}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[var(--border)] space-y-2">
          <button type="button" onClick={() => openQuickAdd('expense')}
            className="w-full flex items-center justify-center gap-2 h-10 rounded-xl bg-[var(--accent)] text-white text-xs font-medium hover:opacity-90 cursor-pointer">
            <Plus className="h-4 w-4" />{!collapsed ? <span>Quick Add</span> : null}
          </button>
          <button type="button" onClick={toggleTheme}
            className={cn('w-full flex items-center gap-2.5 h-9 px-3 rounded-[10px] text-xs text-[var(--text-secondary)] hover:bg-[var(--elevated)] cursor-pointer', collapsed && 'justify-center px-0')}>
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            {!collapsed ? <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span> : null}
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        {/* Polished Mobile App Bar */}
        <header className="md:hidden sticky top-0 z-20 glass-bar border-b border-[var(--border)] pt-safe">
          <div className="h-14 px-4 flex items-center justify-between">
            <Link href="/" className="flex items-center gap-2.5">
              <OrbitLogo className="h-7 w-7" />
              <span className="font-semibold tracking-[-0.025em] text-[15px]">Orbit</span>
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  isOnline ? 'bg-emerald-400' : 'bg-amber-400'
                )}
                title={isOnline ? 'Online' : 'Offline'}
              />
            </Link>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                className="h-8 w-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--elevated)] cursor-pointer"
                aria-label="Search commands"
              >
                <Search className="h-4 w-4" />
              </button>
              <Link
                href="/notifications"
                className="relative h-8 w-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--elevated)]"
                aria-label={hasUnread ? 'Unread notifications' : 'Notifications'}
              >
                <Bell className="h-4 w-4" />
                {hasUnread ? (
                  <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[var(--surface)]" />
                ) : null}
              </Link>
              <Link
                href="/settings"
                className="h-7 w-7 rounded-full bg-[var(--elevated)] border border-[var(--border)] flex items-center justify-center text-[10px] font-semibold text-[var(--text-primary)] ml-0.5"
                aria-label="Settings"
              >
                {user.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()}
              </Link>
            </div>
          </div>
        </header>

        {!isOnline ? (
          <div className="bg-amber-500/12 border-b border-amber-500/25 px-4 py-1.5 text-xs text-amber-300 flex items-center justify-center gap-2">
            <WifiOff className="h-3.5 w-3.5" /><span>Offline mode — showing cached data.</span>
          </div>
        ) : null}
        <main className="flex-1 w-full max-w-[1260px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-28 md:pb-12">
          <InstallPrompt />
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <motion.button
        type="button"
        whileTap={{ scale: 0.9 }}
        whileHover={{ scale: 1.04 }}
        onClick={() => openQuickAdd('expense')}
        className="md:hidden fixed right-4 z-30 h-12 w-12 rounded-2xl bg-[var(--accent)] text-white shadow-lg shadow-violet-950/40 ring-1 ring-white/15 flex items-center justify-center cursor-pointer"
        style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 90px)' }}
        aria-label="Quick capture"
      >
        <Plus className="h-5 w-5" />
      </motion.button>

      {/* Floating Glass Bottom Navigation (Mobile PWA) */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-30 px-3 pointer-events-none"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 14px)' }}
      >
        <div className="pointer-events-auto glass-bar border border-[var(--border)] rounded-2xl shadow-2xl shadow-black/30 grid grid-cols-5 h-16 px-1">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'relative flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors active:scale-90',
                  active ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                )}
              >
                {active ? (
                  <motion.span
                    layoutId="mobile-nav-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                    className="absolute inset-x-1.5 inset-y-1.5 rounded-xl bg-[var(--elevated)] border border-[var(--border)] -z-10"
                  />
                ) : null}
                <Icon className={cn('h-5 w-5 transition-transform duration-150', active ? cn(item.accent, 'scale-105') : '')} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <CommandPalette />
      <QuickAddSheet />
      <PendingExpenseToast />
    </div>
  );
}
