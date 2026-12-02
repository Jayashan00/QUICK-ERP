import type { ReactNode } from 'react';
import { cn } from '@/shared/utils/cn';
import { Card } from '@/shared/components/common/Card';

export interface SummaryCardProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function SummaryCard({
  title,
  subtitle,
  action,
  children,
  className,
}: SummaryCardProps) {
  return (
    <Card className={cn('glass-card h-full rounded-2xl border-white/90', className)}>
      <div className="mb-4 flex flex-col gap-2 border-b border-slate-200/70 pb-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          {subtitle && (
            <p className="mt-0.5 text-xs text-slate-600">
              {subtitle}
            </p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div>{children}</div>
    </Card>
  );
}
