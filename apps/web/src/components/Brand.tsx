import { WalletIcon } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

/** `compact`: only the icon on small screens, where the menu needs the room. */
export function Brand({ href = '/', compact = false }: { href?: string; compact?: boolean }) {
  return (
    <Link href={href} className="flex shrink-0 items-center gap-2 font-semibold tracking-tight whitespace-nowrap" aria-label="gac-finance">
      <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <WalletIcon className="size-4" aria-hidden />
      </span>
      <span className={cn(compact && 'hidden sm:inline')}>gac-finance</span>
    </Link>
  );
}
