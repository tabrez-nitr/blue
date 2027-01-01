'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, LogOut, Mail, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { useOrbit } from '@/components/Providers';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { clearPrivateLocalData } from '@/lib/db';
import { useUIStore } from '@/stores/uiStore';
import type { ThemeMode } from '@/lib/shared';

interface GmailStatusDTO {
  oauthConfigured: boolean;
  connected: boolean;
  email: string | null;
  lastSyncedAt: string | null;
  supportedBanks: string[];
  devSimulationEnabled: boolean;
}

interface PushStatusDTO {
  configured: boolean;
  publicKey: string | null;
  subscribedDevices: number;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

export default function SettingsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, settings, updateSettings, clearAuth } = useOrbit();
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const [signingOut, setSigningOut] = useState(false);
  const [alertPerm, setAlertPerm] = useState<string>('default');

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setAlertPerm(window.Notification.permission);
    }
  }, []);

  const { data: gmail } = useQuery<GmailStatusDTO>({
    queryKey: ['gmail-status'],
    queryFn: () => apiFetch('/api/gmail/status'),
  });

  const { data: pushInfo } = useQuery<PushStatusDTO>({
    queryKey: ['push-status'],
    queryFn: () => apiFetch('/api/push/vapid-key'),
    retry: false,
  });

  const [pushStatusMsg, setPushStatusMsg] = useState<string | null>(null);

  const simulateMutation = useMutation({
    mutationFn: () => apiFetch('/api/pending-transactions/simulate', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pending-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: () => apiFetch('/api/gmail/disconnect', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['gmail-status'] }),
  });

  const [syncResult, setSyncResult] = useState<string | null>(null);
  const syncGmailMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ added: number; skippedSensitive: number; checked?: number; error?: string }>('/api/gmail/sync', {
        method: 'POST',
      }),
    onSuccess: (res) => {
      if (res.error) {
        setSyncResult(res.error);
      } else {
        setSyncResult(
          `Checked ${res.checked ?? 0} bank email(s) · ${res.added} new alert(s), ${res.skippedSensitive} sensitive skipped`
        );
      }
      queryClient.invalidateQueries({ queryKey: ['pending-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['gmail-status'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => setSyncResult(err.message || 'Sync failed — check your Gmail connection.'),
  });

  const requestPushPermission = async () => {
    setPushStatusMsg(null);
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPushStatusMsg('Notifications are not supported on this browser.');
      return;
    }
    const result = await window.Notification.requestPermission();
    setAlertPerm(result);
    if (result !== 'granted') return;

    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      setPushStatusMsg('Browser alerts enabled (background push requires PWA install).');
      return;
    }
    if (!pushInfo?.configured || !pushInfo.publicKey) {
      setPushStatusMsg('Browser alerts enabled. Add VAPID keys on Cloudflare for closed-app push.');
      return;
    }

    try {
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(pushInfo.publicKey) as unknown as BufferSource,
        });
      }
      const json = sub.toJSON();
      await apiFetch('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
          deviceLabel: navigator.userAgent.slice(0, 60),
        }),
      });
      queryClient.invalidateQueries({ queryKey: ['push-status'] });
      setPushStatusMsg('Background push enabled — alerts work even when Orbit is closed.');
    } catch (err) {
      setPushStatusMsg(err instanceof Error ? err.message : 'Failed to subscribe to background push.');
    }
  };

  const testBgPushMutation = useMutation({
    mutationFn: () => apiFetch<{ sent: number; failed: number }>('/api/push/test', { method: 'POST' }),
    onSuccess: (res) =>
      setPushStatusMsg(
        res.sent > 0
          ? `Sent background push to ${res.sent} device(s).`
          : 'No subscribed devices yet — tap Enable Alerts first.'
      ),
    onError: (err: Error) => setPushStatusMsg(err.message),
  });

  if (!user) return null;

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session state even if server request fails
    } finally {
      await clearPrivateLocalData();
      clearAuth();
      router.push('/');
      setSigningOut(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.03em]">Settings</h1>
        <p className="text-sm text-[var(--text-secondary)]">Preferences, alerts, Gmail &amp; account.</p>
      </div>

      <Card>
        <CardHeader><CardTitle>Profile</CardTitle></CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium">{user.name}</p>
            <p className="text-xs text-[var(--text-muted)] font-mono-nums">@{user.username ?? user.email.split('@')[0]}</p>
          </div>
          <Button variant="danger" size="sm" onClick={handleLogout} disabled={signingOut}>
            <LogOut className="h-3.5 w-3.5" /> {signingOut ? 'Signing out...' : 'Sign out'}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Preferences</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div><p className="text-sm font-medium">Theme</p><p className="text-xs text-[var(--text-muted)]">Dark, light, or system appearance.</p></div>
            <select value={theme} onChange={(e) => { const next = e.target.value as ThemeMode; setTheme(next); updateSettings({ theme: next }); }} className="h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm">
              <option value="dark">Dark</option><option value="light">Light</option><option value="system">System</option>
            </select>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-[var(--border)]">
            <div><p className="text-sm font-medium">Active Year</p><p className="text-xs text-[var(--text-muted)]">Controls the year progress tracker.</p></div>
            <select value={settings.activeYear} onChange={(e) => updateSettings({ activeYear: Number(e.target.value) })} className="h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm font-mono-nums">
              {[2026, 2027, 2028, 2029, 2030].map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-[var(--border)]">
            <div><p className="text-sm font-medium">Timezone &amp; Currency</p><p className="text-xs text-[var(--text-muted)]">Regional defaults.</p></div>
            <span className="text-xs font-mono-nums text-[var(--text-secondary)]">{settings.timezone} · {settings.currency} (₹)</span>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-[var(--border)]">
            <div><p className="text-sm font-medium">Monthly Budget</p><p className="text-xs text-[var(--text-muted)]">Used for dashboard tracking.</p></div>
            <input type="number" min="0" step="500" defaultValue={settings.monthlyBudgetPaise / 100}
              onBlur={(e) => { const r = Number(e.target.value); if (Number.isFinite(r) && r >= 0) updateSettings({ monthlyBudgetPaise: Math.round(r * 100) }); }}
              className="w-28 h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm font-mono-nums text-right" />
          </div>
        </CardContent>
      </Card>

      {/* Alerts & Gmail Automation (moved from Expenses) */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-emerald-400" />
            <CardTitle>Alerts &amp; Gmail Detection</CardTitle>
            <Badge tone={gmail?.connected ? 'emerald' : 'default'}>
              {gmail?.connected ? 'Connected' : gmail?.oauthConfigured ? 'Ready' : 'Optional'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {gmail?.connected
              ? `Monitoring ${gmail.email} (read-only) for ${gmail.supportedBanks.join(', ')}. Detected transactions pop up with Add Expense, Edit, or Ignore.`
              : `Connect Gmail (OAuth read-only) to auto-detect bank alerts from ${gmail?.supportedBanks.join(', ') ?? 'HDFC, SBI, ICICI, Axis & Kotak'}. Alerts never auto-approve.`}
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              size="sm"
              variant={alertPerm === 'granted' ? 'secondary' : 'outline'}
              onClick={requestPushPermission}
            >
              <Bell className="h-3.5 w-3.5" />
              {pushInfo?.subscribedDevices
                ? `Background Push (${pushInfo.subscribedDevices})`
                : alertPerm === 'granted'
                ? 'Re-sync Push'
                : alertPerm === 'denied'
                ? 'Alerts Blocked'
                : 'Enable Alerts'}
            </Button>

            {pushInfo?.configured ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => testBgPushMutation.mutate()}
                disabled={testBgPushMutation.isPending}
              >
                {testBgPushMutation.isPending ? 'Pushing...' : 'Test Background Push'}
              </Button>
            ) : null}

            {gmail?.connected ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => syncGmailMutation.mutate()}
                disabled={syncGmailMutation.isPending}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncGmailMutation.isPending ? 'animate-spin' : ''}`} />
                {syncGmailMutation.isPending ? 'Checking...' : 'Sync Gmail now'}
              </Button>
            ) : null}

            <Button
              size="sm"
              variant="secondary"
              onClick={() => simulateMutation.mutate()}
              disabled={simulateMutation.isPending}
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              {simulateMutation.isPending ? 'Sending...' : 'Test bank alert'}
            </Button>

            {gmail?.connected ? (
              <Button size="sm" variant="danger" onClick={() => disconnectMutation.mutate()}>
                Disconnect Gmail
              </Button>
            ) : gmail?.oauthConfigured ? (
              <a href="/api/gmail/connect">
                <Button size="sm" variant="secondary">Connect Gmail</Button>
              </a>
            ) : null}
          </div>

          {pushStatusMsg ? (
            <p className="text-xs text-emerald-400 font-mono-nums">{pushStatusMsg}</p>
          ) : null}
          {syncResult ? (
            <p className="text-xs text-[var(--text-secondary)] font-mono-nums">{syncResult}</p>
          ) : null}

          <div className="rounded-xl bg-[var(--elevated)]/60 border border-[var(--border)] p-3.5 space-y-1.5 text-[11px] text-[var(--text-secondary)]">
            <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Privacy Guarantees
            </div>
            <ul className="space-y-1 list-disc list-inside leading-relaxed">
              <li>Read-only access (<code>gmail.readonly</code>) — can never send or delete emails.</li>
              <li>Queries only official bank alert senders (HDFC, SBI, ICICI, Axis, Kotak).</li>
              <li>Skips OTPs, CVVs, PINs, passwords, KYC, and statements immediately.</li>
              <li>Never stores raw email bodies — only parsed amount, merchant &amp; masked account.</li>
              <li>Refresh token encrypted with AES-GCM 256-bit and revoked with Google on disconnect.</li>
            </ul>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Install Orbit PWA</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-xs text-[var(--text-secondary)] leading-relaxed">
          <p><strong className="text-[var(--text-primary)]">Android / Chrome / Edge:</strong> Tap the browser menu and select <em>Install app</em> or <em>Add to Home screen</em>.</p>
          <p><strong className="text-[var(--text-primary)]">iOS / Safari:</strong> Tap the <em>Share</em> icon in the toolbar, then choose <em>Add to Home Screen</em> for a full-screen standalone experience.</p>
        </CardContent>
      </Card>
    </div>
  );
}
