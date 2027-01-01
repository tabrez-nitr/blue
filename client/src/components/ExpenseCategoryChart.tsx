'use client';

import { useMemo } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/primitives';
import { formatINR } from '@/lib/shared';
import { cn } from '@/lib/utils';

const CATEGORY_PALETTE = [
  '#10B981', // emerald
  '#8B5CF6', // violet
  '#3B82F6', // blue
  '#F59E0B', // amber
  '#EC4899', // pink
  '#06B6D4', // cyan
  '#F97316', // orange
  '#6366F1', // indigo
  '#84CC16', // lime
  '#71717A', // zinc
];

export interface ChartTxInput {
  type: 'expense' | 'income' | 'transfer' | 'refund';
  amountPaise: number;
  category: string;
}

export function ExpenseCategoryChart({
  transactions,
  hideFinancials,
  selectedCategory,
  onSelectCategory,
}: {
  transactions: ChartTxInput[];
  hideFinancials: boolean;
  selectedCategory: string | null;
  onSelectCategory: (cat: string | null) => void;
}) {
  const { items, totalPaise } = useMemo(() => {
    const totals = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.type === 'expense') {
        totals.set(tx.category, (totals.get(tx.category) ?? 0) + tx.amountPaise);
      } else if (tx.type === 'refund') {
        const cur = totals.get(tx.category) ?? 0;
        if (cur > 0) totals.set(tx.category, Math.max(0, cur - tx.amountPaise));
      }
    }

    const sorted = Array.from(totals.entries())
      .filter(([, amt]) => amt > 0)
      .sort((a, b) => b[1] - a[1]);

    const total = sorted.reduce((sum, [, amt]) => sum + amt, 0);
    const list = sorted.map(([name, amountPaise], idx) => ({
      name,
      amountPaise,
      pct: total > 0 ? Math.round((amountPaise / total) * 100) : 0,
      color: CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length],
    }));

    return { items: list, totalPaise: total };
  }, [transactions]);

  if (items.length === 0) {
    return (
      <Card className="p-5 text-center text-xs text-[var(--text-muted)]">
        No expenses in the selected date range to chart.
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2 w-full">
          <CardTitle>Spending by Category</CardTitle>
          {selectedCategory ? (
            <button
              type="button"
              onClick={() => onSelectCategory(null)}
              className="text-xs text-emerald-400 hover:underline cursor-pointer"
            >
              Show all categories
            </button>
          ) : (
            <span className="text-xs text-[var(--text-muted)] font-mono-nums">
              {items.length} {items.length === 1 ? 'category' : 'categories'}
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center pt-2">
        {/* Donut Chart */}
        <div className="md:col-span-5 relative h-[180px] w-full flex items-center justify-center">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={items}
                dataKey="amountPaise"
                nameKey="name"
                innerRadius={54}
                outerRadius={78}
                paddingAngle={items.length > 1 ? 3 : 0}
                stroke="none"
              >
                {items.map((entry) => (
                  <Cell
                    key={entry.name}
                    fill={entry.color}
                    opacity={!selectedCategory || selectedCategory === entry.name ? 1 : 0.28}
                    className="cursor-pointer transition-opacity"
                    onClick={() =>
                      onSelectCategory(selectedCategory === entry.name ? null : entry.name)
                    }
                  />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  backgroundColor: '#18181B',
                  border: '1px solid #27272A',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: '#FAFAFA',
                }}
                formatter={(val: number, name: string) => [
                  formatINR(val, { hideAmount: hideFinancials }),
                  name,
                ]}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Total
            </span>
            <span className="text-sm font-semibold font-mono-nums text-[var(--text-primary)]">
              {formatINR(totalPaise, { hideAmount: hideFinancials })}
            </span>
          </div>
        </div>

        {/* Category Breakdown Bars */}
        <div className="md:col-span-7 space-y-2.5">
          {items.map((item) => {
            const active = selectedCategory === item.name;
            return (
              <button
                key={item.name}
                type="button"
                onClick={() => onSelectCategory(active ? null : item.name)}
                className={cn(
                  'w-full text-left space-y-1 p-1.5 -mx-1.5 rounded-xl transition-colors cursor-pointer',
                  active
                    ? 'bg-[var(--elevated)]'
                    : 'hover:bg-[var(--elevated)]/50',
                  selectedCategory && !active && 'opacity-45'
                )}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-2 min-w-0 font-medium text-[var(--text-primary)]">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate">{item.name}</span>
                  </span>
                  <span className="font-mono-nums text-[var(--text-secondary)] shrink-0">
                    {formatINR(item.amountPaise, { hideAmount: hideFinancials })}{' '}
                    <span className="text-[var(--text-muted)]">({item.pct}%)</span>
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[var(--elevated)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${Math.max(item.pct, 2)}%`, backgroundColor: item.color }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
