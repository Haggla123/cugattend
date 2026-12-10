import Image from 'next/image';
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
      <div className={cn('flex h-11 w-10 shrink-0 items-center justify-center', inverted && 'rounded-xl bg-white/95 p-1 shadow-sm')}>
        <Image
          src="/cug-crest-mark.png"
          alt="Catholic University of Ghana crest"
          width={56}
          height={56}
          className="h-full w-full object-contain"
          priority
        />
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
