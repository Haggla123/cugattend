'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

type ButtonVariant =
  | 'primary'
  | 'accent'
  | 'secondary'
  | 'success'
  | 'danger'
  | 'outline'
  | 'ghost';
type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-[#176B3A] text-white border border-[#176B3A] hover:bg-[#14532D] hover:border-[#14532D] shadow-xs',
  accent:
    'bg-[#B6191A] text-white border border-[#B6191A] hover:bg-[#991516] hover:border-[#991516] shadow-xs',
  secondary:
    'bg-white text-[#176B3A] border border-[#CBD5E1] hover:bg-[#FFF8E1] hover:border-[#176B3A]/40 shadow-2xs',
  success:
    'bg-[#15803D] text-white border border-[#15803D] hover:bg-[#166534] hover:border-[#166534] shadow-xs',
  danger:
    'bg-[#B6191A] text-white border border-[#B6191A] hover:bg-[#991516] hover:border-[#991516] shadow-xs',
  outline:
    'bg-white text-[#B6191A] border border-[#FCA5A5] hover:bg-[#FEF2F2] hover:border-[#B6191A]',
  ghost:
    'bg-transparent text-[#176B3A] border border-transparent hover:bg-[#E2E8F0]/60',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-[12px] rounded-[8px]',
  md: 'h-10 px-4 text-[13px] rounded-[8px]',
  lg: 'h-12 px-5 text-[14px] rounded-[10px]',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#176B3A] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none active:scale-[0.99] cursor-pointer',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}
