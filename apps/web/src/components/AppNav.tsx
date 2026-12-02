'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/home', label: 'Início' },
  { href: '/statement', label: 'Extrato' },
] as const;

/** Main menu of the signed-in pages; the current one is marked for screen readers too. */
export function AppNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Principal">
      <ul className="flex items-center gap-1">
        {LINKS.map(({ href, label }) => {
          const current = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
                  current && 'bg-muted text-foreground',
                )}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
