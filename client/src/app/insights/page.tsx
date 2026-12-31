'use client';

import { BarChart3 } from 'lucide-react';
import { Card, EmptyState } from '@/components/ui/primitives';

export default function InsightsPage() {
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-semibold tracking-[-0.03em]">Insights &amp; Reviews</h1><p className="text-sm text-[var(--text-secondary)]">Weekly reviews, monthly analytics &amp; 2027 Year in Review.</p></div>
      <Card><EmptyState icon={<BarChart3 className="h-5 w-5 text-violet-400" />} title="Keep logging data for insights" description="Cross-module weekly, monthly, and annual analytics unlock automatically as you record data." /></Card>
    </div>
  );
}
