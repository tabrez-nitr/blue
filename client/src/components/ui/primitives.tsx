'use client';

import React from 'react';
import { cn } from '@/lib/utils';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
  size?: 'sm' | 'md' | 'lg' | 'icon';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', type = 'button', ...props }, ref) => {
    const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
      primary: 'bg-[var(--accent)] text-white hover:opacity-92 active:scale-[0.96] border border-transparent',
      secondary: 'bg-[var(--elevated)] text-[var(--text-primary)] hover:bg-[var(--border)]/70 active:scale-[0.96] border border-[var(--border)]',
      outline: 'bg-transparent text-[var(--text-primary)] hover:bg-[var(--elevated)] active:scale-[0.96] border border-[var(--border)]',
      ghost: 'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--elevated)] active:scale-[0.95] border border-transparent',
      danger: 'bg-red-500/10 text-red-500 hover:bg-red-500/20 active:scale-[0.96] border border-red-500/20',
    };
    const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
      sm: 'h-9 px-3.5 text-xs rounded-[10px] gap-2 whitespace-nowrap shrink-0',
      md: 'h-10 px-4 text-sm rounded-xl gap-2 whitespace-nowrap shrink-0',
      lg: 'h-11 px-5 text-sm rounded-xl gap-2.5 whitespace-nowrap shrink-0',
      icon: 'h-9 w-9 rounded-[10px] justify-center shrink-0',
    };
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center font-medium transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50',
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-2xl bg-[var(--surface)] border border-[var(--border)]', className)} {...props} />;
}

export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex items-center justify-between gap-3 px-5 pt-5 pb-3', className)} {...props} />;
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('text-sm font-medium text-[var(--text-primary)] tracking-[-0.01em]', className)} {...props} />;
}

export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-5 pb-5', className)} {...props} />;
}

export function Badge({
  className,
  tone = 'default',
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: 'default' | 'violet' | 'emerald' | 'blue' | 'amber' | 'red' }) {
  const tones = {
    default: 'bg-[var(--elevated)] text-[var(--text-secondary)] border-[var(--border)]',
    violet: 'bg-violet-500/12 text-violet-400 border-violet-500/20',
    emerald: 'bg-emerald-500/12 text-emerald-400 border-emerald-500/20',
    blue: 'bg-blue-500/12 text-blue-400 border-blue-500/20',
    amber: 'bg-amber-500/12 text-amber-400 border-amber-500/20',
    red: 'bg-red-500/12 text-red-400 border-red-500/20',
  };
  return (
    <span className={cn('inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-full border whitespace-nowrap', tones[tone], className)} {...props} />
  );
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'w-full h-9 px-3 rounded-[10px] bg-[var(--elevated)] border border-[var(--border)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20 transition-colors',
        className
      )}
      {...props}
    />
  )
);
Input.displayName = 'Input';

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-[var(--elevated)]', className)} />;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-8 px-4">
      <div className="h-10 w-10 rounded-xl bg-[var(--elevated)] border border-[var(--border)] flex items-center justify-center text-[var(--text-muted)] mb-3">
        {icon}
      </div>
      <p className="text-sm font-medium text-[var(--text-primary)]">{title}</p>
      <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-[260px] leading-relaxed">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
