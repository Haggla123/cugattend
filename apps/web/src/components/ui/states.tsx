'use client';

import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export function LoadingState({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-[12px] border border-[#E2E8F0] bg-white p-8 text-center shadow-xs">
      <Loader2 className="h-7 w-7 animate-spin text-[#0F274A]" aria-hidden="true" />
      <p className="text-[14px] font-medium text-[#475569]">{label}</p>
    </div>
  );
}

export function ErrorBanner({
  title = 'Unable to complete request',
  message,
  action,
  className,
}: {
  title?: string;
  message: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        'flex items-start gap-3 rounded-[12px] bg-[#FFDAD6] p-4 text-[#410002]',
        className,
      )}
    >
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="flex-1 space-y-1">
        <p className="text-[13px] font-semibold">{title}</p>
        <p className="text-[13px] leading-5">{message}</p>
        {action && <div className="pt-2">{action}</div>}
      </div>
    </div>
  );
}

export function InfoBanner({
  title,
  message,
  className,
}: {
  title?: string;
  message: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        'flex items-start gap-3 rounded-[12px] border border-[#93C5FD] bg-[#EFF6FF] p-4 text-[#1E3A8A]',
        className,
      )}
    >
      <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
      <div className="flex-1 space-y-0.5">
        {title && <p className="text-[13px] font-semibold">{title}</p>}
        <p className="text-[13px] leading-5 text-[#1E40AF]">{message}</p>
      </div>
    </div>
  );
}

export function SuccessBanner({
  title,
  message,
  className,
}: {
  title: string;
  message: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        'flex items-start gap-3 rounded-[12px] bg-[#DCFCE7] p-4 text-[#14532D]',
        className,
      )}
    >
      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="flex-1 space-y-0.5">
        <p className="text-[13px] font-semibold">{title}</p>
        <p className="text-[13px] leading-5">{message}</p>
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-[12px] border border-dashed border-[#C4C6CF] bg-white p-10 text-center">
      {icon && (
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#F5F3F6] text-[#0F274A]">
          {icon}
        </div>
      )}
      <h3 className="text-[16px] font-semibold text-[#1B1B1E]">{title}</h3>
      <p className="max-w-md text-[14px] text-[#44474E]">{description}</p>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
