import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { proxy } from '../src/proxy';

/**
 * Pages with their own security policy (the checkout's Paddle frame, the early-access bot check)
 * only work when the browser loads them fresh: it keeps the policy of the page it first loaded.
 * Next.js's in-app requests for them get an empty answer, which makes Next.js load them fresh.
 */
const visit = (path: string, headers: Record<string, string> = {}) =>
  proxy(new NextRequest(new URL(path, 'http://localhost:3000'), { headers }));

describe('Pages with their own security policy', () => {
  it('answer an in-app navigation or prefetch with nothing, so the page is loaded fresh', () => {
    for (const path of ['/early-access?source=header', '/checkout?plan=essential']) {
      const res = visit(path, { 'sec-fetch-dest': 'empty' });
      expect(res.status).toBe(204);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('vary')).toBe('sec-fetch-dest');
      expect(res.headers.get('content-security-policy')).toBeNull();
    }
  });

  it('load normally when the browser asks for the page itself (or doesn’t say), with their own policy', () => {
    for (const headers of [{ 'sec-fetch-dest': 'document' }, {}] as Record<string, string>[]) {
      const res = visit('/early-access', headers);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-security-policy')).toContain('https://challenges.cloudflare.com');
    }
  });

  it('leave every other page’s in-app navigation alone', () => {
    const res = visit('/pricing', { 'sec-fetch-dest': 'empty' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).not.toContain('challenges.cloudflare.com');
  });
});
