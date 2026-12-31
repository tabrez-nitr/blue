'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, setCsrfToken } from '@/lib/api';
import { applyThemeToDom, useUIStore } from '@/stores/uiStore';
import { DEFAULT_DASHBOARD_LAYOUT, type UserDTO, type UserSettingsDTO } from '@/lib/shared';

interface AuthMeResponse {
  authenticated: boolean;
  user: UserDTO | null;
  csrfToken: string | null;
  authConfig: { googleEnabled: boolean; devLoginEnabled: boolean };
}

interface OrbitContextValue {
  user: UserDTO | null;
  settings: UserSettingsDTO;
  authLoading: boolean;
  googleEnabled: boolean;
  devLoginEnabled: boolean;
  updateSettings: (patch: Partial<UserSettingsDTO>) => void;
  setAuthenticatedUser: (user: UserDTO, csrfToken: string) => void;
  clearAuth: () => void;
  refreshAuth: () => void;
}

const FALLBACK_SETTINGS: UserSettingsDTO = {
  theme: 'dark',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  activeYear: 2027,
  monthlyBudgetPaise: 1500000,
  budgetAlertThresholdPct: 80,
  hideFinancialsOnLockScreen: true,
  showYearDotGrid: true,
  dashboardLayout: DEFAULT_DASHBOARD_LAYOUT,
  notificationPrefs: {
    pendingTransactions: true,
    targetDeadlines: true,
    habitReminders: true,
    opportunityDeadlines: true,
    budgetWarnings: true,
    dailyReflection: true,
    weeklyReview: true,
    quietHoursStart: '23:00',
    quietHoursEnd: '07:00',
  },
};

const OrbitContext = createContext<OrbitContextValue | null>(null);

export function useOrbit() {
  const ctx = useContext(OrbitContext);
  if (!ctx) throw new Error('useOrbit must be used inside OrbitProvider');
  return ctx;
}

function OrbitProviderInner({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const theme = useUIStore((s) => s.theme);
  const setOnline = useUIStore((s) => s.setOnline);

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    setOnline(navigator.onLine);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [setOnline]);

  const authQuery = useQuery<AuthMeResponse>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const data = await apiFetch<AuthMeResponse>('/api/auth/me');
      setCsrfToken(data.csrfToken);
      return data;
    },
    staleTime: 60_000,
    retry: 1,
  });

  const settingsQuery = useQuery<UserSettingsDTO>({
    queryKey: ['settings'],
    queryFn: () => apiFetch<UserSettingsDTO>('/api/settings'),
    enabled: Boolean(authQuery.data?.authenticated),
    staleTime: 60_000,
  });

  const updateSettingsMutation = useMutation({
    mutationFn: (patch: Partial<UserSettingsDTO>) =>
      apiFetch<UserSettingsDTO>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['settings'], updated);
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  return (
    <OrbitContext.Provider
      value={{
        user: authQuery.data?.user ?? null,
        settings: settingsQuery.data ?? FALLBACK_SETTINGS,
        authLoading: authQuery.isLoading,
        googleEnabled: authQuery.data?.authConfig.googleEnabled ?? false,
        devLoginEnabled: authQuery.data?.authConfig.devLoginEnabled ?? false,
        updateSettings: (patch) => updateSettingsMutation.mutate(patch),
        setAuthenticatedUser: (user, csrfToken) => {
          setCsrfToken(csrfToken);
          queryClient.setQueryData<AuthMeResponse>(['auth-me'], {
            authenticated: true,
            user,
            csrfToken,
            authConfig: authQuery.data?.authConfig ?? { googleEnabled: false, devLoginEnabled: true },
          });
          queryClient.invalidateQueries({ queryKey: ['settings'] });
          queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        },
        clearAuth: () => {
          setCsrfToken(null);
          queryClient.setQueryData<AuthMeResponse>(['auth-me'], {
            authenticated: false,
            user: null,
            csrfToken: null,
            authConfig: authQuery.data?.authConfig ?? { googleEnabled: false, devLoginEnabled: true },
          });
          queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth-me' });
        },
        refreshAuth: () => {
          queryClient.invalidateQueries({ queryKey: ['auth-me'] });
        },
      }}
    >
      {children}
    </OrbitContext.Provider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { refetchOnWindowFocus: true, retry: 1 },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <OrbitProviderInner>{children}</OrbitProviderInner>
    </QueryClientProvider>
  );
}
