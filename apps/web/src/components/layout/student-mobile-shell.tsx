'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Image from 'next/image';
import { History, Smartphone } from 'lucide-react';
import { cn } from '@/lib/utils';

export function StudentMobileShell({
  title,
  subtitle,
  rightSlot,
  showBottomNav = true,
  children,
}: {
  title: string;
  subtitle?: string;
  rightSlot?: ReactNode;
  showBottomNav?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const isHistory = pathname.startsWith('/student/history');
  const isDevice = pathname.startsWith('/student/device');

  return (
    <div className="min-h-screen bg-transparent flex justify-center">
      <div className="w-full max-w-[520px] min-h-screen bg-white/35 backdrop-blur-xl flex flex-col justify-between border-x border-white/70 shadow-[0_18px_55px_-42px_rgba(15,39,74,0.5)]">
        {/* Top Institutional Header */}
        <header className="sticky top-0 z-20 px-4 pt-5 pb-3 flex items-center justify-between gap-3 border-b border-white/70 bg-white/75 backdrop-blur-xl">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-9 shrink-0 items-center justify-center" title="Catholic University of Ghana">
              <Image src="/cug-crest-mark.png" alt="CUG crest" width={48} height={48} className="h-full w-full object-contain" />
            </div>
            <div className="min-w-0">
              <h1 className="font-headline text-[16px] font-semibold text-[#1B1B1E] truncate">
                {title}
              </h1>
              {subtitle && (
                <p className="font-mono text-[12px] text-[#44474E] truncate tabular-nums">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {rightSlot}
        </header>

        {/* Main Content */}
        <main className="flex-1 px-4 py-4 flex flex-col gap-4">{children}</main>

        {/* Shared Bottom Navigation (History & My Device per Stitch screens 13 & 14) */}
        {showBottomNav && (
          <nav
            aria-label="Student Navigation"
            className="sticky bottom-0 bg-white/80 backdrop-blur-xl border-t border-white/80 px-4 py-2 grid grid-cols-2 gap-2"
          >
            <Link
              href="/student/history"
              aria-current={isHistory ? 'page' : undefined}
              className={cn(
                'flex flex-col items-center justify-center gap-1 py-1.5 rounded-[8px] transition-colors',
                isHistory
                  ? 'bg-[#DDF1E3]/60 text-[#176B3A]'
                  : 'text-[#44474E] hover:bg-[#F5F3F6]',
              )}
            >
              <History className="h-5 w-5" aria-hidden="true" />
              <span className="text-[11px] font-semibold">History</span>
            </Link>
            <Link
              href="/student/device"
              aria-current={isDevice ? 'page' : undefined}
              className={cn(
                'flex flex-col items-center justify-center gap-1 py-1.5 rounded-[8px] transition-colors',
                isDevice
                  ? 'bg-[#DDF1E3]/60 text-[#176B3A]'
                  : 'text-[#44474E] hover:bg-[#F5F3F6]',
              )}
            >
              <Smartphone className="h-5 w-5" aria-hidden="true" />
              <span className="text-[11px] font-semibold">My Device</span>
            </Link>
          </nav>
        )}
      </div>
    </div>
  );
}
