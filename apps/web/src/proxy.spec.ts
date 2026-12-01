import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { proxy } from './proxy';

describe('proxy', () => {
  it('sends visitors without a session to /signin, keeping where they were going', () => {
    const res = proxy(new NextRequest('http://web.test/home?tab=1'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('http://web.test/signin?next=%2Fhome%3Ftab%3D1');
  });

  it('lets requests with a session cookie through', () => {
    const res = proxy(new NextRequest('http://web.test/home', { headers: { cookie: 'gac_rt=sealed' } }));
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('x-middleware-next')).toBe('1');
  });
});
