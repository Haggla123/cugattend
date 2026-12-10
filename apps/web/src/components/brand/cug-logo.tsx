import { GraduationCap } from 'lucide-react';
import { cn } from '@/lib/utils';

export function CugLogo({
  subtitle = 'Catholic University of Ghana',
  inverted = false,
  compact = false,
}: {
  subtitle?: string;
  inverted?: boolean;
  compact?: boolean;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={cn(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px]',
          inverted ? 'bg-white text-[#A87500]' : 'bg-[#176B3A] text-[#FCD34D]',
        )}
      >
        <GraduationCap className="h-5 w-5" aria-hidden="true" />
      </div>
      {!compact && (
        <div className="min-w-0">
          <p
            className={cn(
              'font-headline text-[16px] font-bold leading-tight',
              inverted ? 'text-white' : 'text-[#176B3A]',
            )}
          >
            CUG Attend
          </p>
          <p
            className={cn(
              'truncate text-[12px]',
              inverted ? 'text-[#DDF1E3]' : 'text-[#44474E]',
            )}
          >
            {subtitle}
          </p>
        </div>
      )}
    </div>
  );
}
