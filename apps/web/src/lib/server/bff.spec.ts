import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { forwardedQuery, idempotencyHeader } from './bff';

const request = (url: string, headers: Record<string, string> = {}) => new NextRequest(`http://web.test${url}`, { headers });

describe('forwardedQuery', () => {
  it('keeps only the allowed names that have a value, in the given order', () => {
    expect(forwardedQuery(request('/x?to=2026-12-02&admin=1&from=2026-11-01&cursor='), ['from', 'to', 'cursor'])).toBe(
      '?from=2026-11-01&to=2026-12-02',
    );
  });

  it('encodes the values again', () => {
    expect(forwardedQuery(request('/x?q=Jo%C3%A3o%20%26%20Maria'), ['q'])).toBe('?q=Jo%C3%A3o+%26+Maria');
  });

  it('is empty when nothing is left', () => {
    expect(forwardedQuery(request('/x?other=1'), ['q'])).toBe('');
  });
});

describe('idempotencyHeader', () => {
  it('passes the browser key unchanged', () => {
    expect(idempotencyHeader(request('/x', { 'Idempotency-Key': 'key-1' }))).toEqual({ 'idempotency-key': 'key-1' });
  });

  it('sends none when the browser sent none, for the API to refuse', () => {
    expect(idempotencyHeader(request('/x'))).toEqual({});
  });
});
