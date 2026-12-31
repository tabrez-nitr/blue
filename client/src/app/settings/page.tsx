'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { useOrbit } from '@/components/Providers';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { clearPrivateLocalData } from '@/lib/db';
import { useUIStore } from '@/stores/uiStore';
import type { ThemeMode } from '@/lib/shared';

export default function SettingsPage() {
  const router = useRouter();
  const { user, settings, updateSettings, clearAuth } = useOrbit();
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const [signingOut, setSigningOut] = useState(false);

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
      <div><h1 className="text-2xl font-semibold tracking-[-0.03em]">Settings</h1><p className="text-sm text-[var(--text-secondary)]">Preferences, privacy &amp; account.</p></div>
      <Card>
        <CardHeader><CardTitle>Profile</CardTitle></CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <div><p className="text-sm font-medium">{user.name}</p><p className="text-xs text-[var(--text-muted)] font-mono-nums">@{user.username ?? user.email.split('@')[0]}</p></div>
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
