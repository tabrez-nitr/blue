'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ThemeMode } from '@/lib/shared';
import type { NotificationTone } from '@/lib/sound';

export type QuickAddTab = 'expense' | 'target' | 'thought' | 'event';

interface UIState {
  theme: ThemeMode;
  sidebarCollapsed: boolean;
  commandPaletteOpen: boolean;
  quickAddOpen: boolean;
  quickAddTab: QuickAddTab;
  isOnline: boolean;
  hideFinancials: boolean;
  notificationTone: NotificationTone;

  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setSidebarCollapsed: (c: boolean) => void;
  setCommandPaletteOpen: (o: boolean) => void;
  openQuickAdd: (tab?: QuickAddTab) => void;
  closeQuickAdd: () => void;
  setOnline: (online: boolean) => void;
  toggleHideFinancials: () => void;
  setNotificationTone: (tone: NotificationTone) => void;
}

export function applyThemeToDom(theme: ThemeMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  root.classList.toggle('dark', theme === 'dark' || (theme === 'system' && prefersDark));
}

export const useUIStore = create<UIState>()(
  persist(
    (set, get) => ({
      theme: 'dark',
      sidebarCollapsed: false,
      commandPaletteOpen: false,
      quickAddOpen: false,
      quickAddTab: 'expense',
      isOnline: true,
      hideFinancials: false,
      notificationTone: 'chime',

      setTheme: (theme) => {
        applyThemeToDom(theme);
        set({ theme });
      },
      toggleTheme: () => {
        const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark';
        applyThemeToDom(next);
        set({ theme: next });
      },
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
      openQuickAdd: (tab = 'expense') => set({ quickAddOpen: true, quickAddTab: tab }),
      closeQuickAdd: () => set({ quickAddOpen: false }),
      setOnline: (isOnline) => set({ isOnline }),
      toggleHideFinancials: () => set((s) => ({ hideFinancials: !s.hideFinancials })),
      setNotificationTone: (notificationTone) => set({ notificationTone }),
    }),
    {
      name: 'orbit-ui-prefs',
      partialize: (s) => ({
        theme: s.theme,
        sidebarCollapsed: s.sidebarCollapsed,
        hideFinancials: s.hideFinancials,
        notificationTone: s.notificationTone,
      }),
    }
  )
);
