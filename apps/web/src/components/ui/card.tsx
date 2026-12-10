import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function Card({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-[16px] border border-white/75 bg-white/75 shadow-[0_12px_36px_-24px_rgba(15,39,74,0.42)] backdrop-blur-xl transition-shadow duration-200',
        className,
      )}
    >
      {children}
    </div>
  );
}

type StatTone = 'navy' | 'green' | 'amber' | 'red' | 'blue';

const STAT_TONE_CLASSES: Record<
  StatTone,
  { border: string; iconBg: string; valueText: string }
> = {
  navy: {
    border: 'border-t-[3px] border-t-[#176B3A]',
    iconBg: 'bg-[#FFF2C6] text-[#176B3A]',
    valueText: 'text-[#176B3A]',
  },
  green: {
    border: 'border-t-[3px] border-t-[#15803D]',
    iconBg: 'bg-[#DCFCE7] text-[#15803D]',
    valueText: 'text-[#14532D]',
  },
  amber: {
    border: 'border-t-[3px] border-t-[#D97706]',
    iconBg: 'bg-[#FEF3C7] text-[#B45309]',
    valueText: 'text-[#92400E]',
  },
  red: {
    border: 'border-t-[3px] border-t-[#B6191A]',
    iconBg: 'bg-[#FEE2E2] text-[#B6191A]',
    valueText: 'text-[#B6191A]',
  },
  blue: {
    border: 'border-t-[3px] border-t-[#A87500]',
    iconBg: 'bg-[#FFF2C6] text-[#A87500]',
    valueText: 'text-[#664400]',
  },
};

export function StatCard({
  label,
  value,
  subtext,
  icon,
  tone = 'navy',
  badge,
  className,
}: {
  label: string;
  value: ReactNode;
  subtext?: ReactNode;
  icon?: ReactNode;
  tone?: StatTone;
  badge?: ReactNode;
  className?: string;
}) {
  const styles = STAT_TONE_CLASSES[tone];
  return (
    <Card className={cn('p-5 flex flex-col justify-between gap-3', styles.border, className)}>
      <div className="flex items-start justify-between gap-3">
        <span className="text-[12px] font-semibold uppercase tracking-wide text-[#475569]">
          {label}
        </span>
        {icon && (
          <div
            className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]',
              styles.iconBg,
            )}
          >
            {icon}
          </div>
        )}
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <span
          className={cn(
            'font-headline text-[30px] font-bold leading-none tabular-nums',
            styles.valueText,
          )}
        >
          {value}
        </span>
        {badge}
      </div>
      {subtext && <div className="text-[12px] text-[#475569]">{subtext}</div>}
    </Card>
  );
}
