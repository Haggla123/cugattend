import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type BadgeVariant =
  | 'navy'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'neutral'
  | 'outline';

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  navy: 'bg-[#FFF2C6] text-[#176B3A] border border-[#F3E3AA]',
  success: 'bg-[#DCFCE7] text-[#14532D] border border-[#86EFAC]',
  warning: 'bg-[#FEF3C7] text-[#78350F] border border-[#FCD34D]',
  danger: 'bg-[#FEE2E2] text-[#991B1B] border border-[#FCA5A5]',
  info: 'bg-[#FFF2C6] text-[#664400] border border-[#D8C68E]',
  neutral: 'bg-[#F1F5F9] text-[#334155] border border-[#CBD5E1]',
  outline: 'bg-white border border-[#CBD5E1] text-[#334155]',
};

export function Badge({
  variant = 'neutral',
  className,
  children,
}: {
  variant?: BadgeVariant;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      role="status"
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold leading-[14px] tracking-[0.15px] whitespace-nowrap',
        VARIANT_CLASSES[variant],
        className,
      )}
    >
      {children}
    </span>
  );
}
