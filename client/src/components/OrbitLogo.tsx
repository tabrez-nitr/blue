import { cn } from '@/lib/utils';

export function OrbitLogo({ className }: { className?: string }) {
  return (
    <img
      src="/logo.png"
      alt="Orbit"
      width={32}
      height={32}
      className={cn(
        'h-7 w-7 rounded-lg object-cover shrink-0 select-none',
        className
      )}
    />
  );
}
