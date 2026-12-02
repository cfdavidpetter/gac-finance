import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppNav } from './AppNav';

const navigation = vi.hoisted(() => ({ pathname: '/home' }));
vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }));

describe('AppNav', () => {
  it('links to the home and the statement, marking where the user is', () => {
    navigation.pathname = '/statement';
    render(<AppNav />);

    const nav = screen.getByRole('navigation', { name: 'Principal' });
    expect(nav).toContainElement(screen.getByRole('link', { name: 'Início' }));
    expect(screen.getByRole('link', { name: 'Início' })).toHaveAttribute('href', '/home');
    expect(screen.getByRole('link', { name: 'Início' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Extrato' })).toHaveAttribute('href', '/statement');
    expect(screen.getByRole('link', { name: 'Extrato' })).toHaveAttribute('aria-current', 'page');
  });

  it('on the home, the home is the current one', () => {
    navigation.pathname = '/home';
    render(<AppNav />);
    expect(screen.getByRole('link', { name: 'Início' })).toHaveAttribute('aria-current', 'page');
  });
});
