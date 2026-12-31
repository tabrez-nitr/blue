'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { Badge, Button, Card, EmptyState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';

export default function NotificationsPage() {
  const queryClient = useQueryClient();
  const { data = [], isLoading } = useQuery<any[]>({ queryKey: ['notifications'], queryFn: () => apiFetch('/api/notifications') });
  const markAllRead = useMutation({
    mutationFn: () => apiFetch('/api/notifications/read-all', { method: 'POST' }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['notifications'] }); queryClient.invalidateQueries({ queryKey: ['dashboard'] }); },
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div><h1 className="text-2xl font-semibold tracking-[-0.03em]">Notifications</h1><p className="text-sm text-[var(--text-secondary)]">Transaction approvals, deadlines &amp; reminders.</p></div>
        {data.some((n) => !n.isRead) ? <Button variant="secondary" size="sm" onClick={() => markAllRead.mutate()}><CheckCheck className="h-3.5 w-3.5" /> Mark all read</Button> : null}
      </div>
      {!isLoading && data.length === 0 ? (
        <Card><EmptyState icon={<Bell className="h-5 w-5" />} title="All caught up" description="No notifications yet." /></Card>
      ) : (
        <Card><div className="divide-y divide-[var(--border)]">{data.map((n) => (
          <div key={n.id} className="px-5 py-3.5 flex items-start justify-between gap-3">
            <div><p className={`text-sm ${n.isRead ? 'text-[var(--text-secondary)]' : 'font-medium'}`}>{n.title}</p><p className="text-xs text-[var(--text-muted)] mt-0.5">{n.body}</p></div>
            <Badge>{n.category}</Badge>
          </div>
        ))}</div></Card>
      )}
    </div>
  );
}
