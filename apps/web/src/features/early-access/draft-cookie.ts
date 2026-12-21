import 'server-only';
import type { NextRequest, NextResponse } from 'next/server';
import { DRAFT_DAYS } from './server';

/**
 * The key to a visitor's saved answers (D-154), in a private cookie: scripts can't read it, only
 * this site gets it, and over a secure connection its name starts with __Host- (sent only to this
 * exact site, only securely). It lasts as long as the answers it unlocks.
 */
const secure = (request: NextRequest) => request.nextUrl.protocol === 'https:';
const nameFor = (request: NextRequest) => (secure(request) ? '__Host-buku_ea' : 'buku_ea');

/** The visitor's draft key, if they have one and it has the shape of one. */
export function draftKeyFrom(request: NextRequest): string | null {
  const value = request.cookies.get(nameFor(request))?.value;
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

export function setDraftCookie(response: NextResponse, request: NextRequest, key: string) {
  response.cookies.set(nameFor(request), key, {
    httpOnly: true,
    secure: secure(request),
    sameSite: 'strict',
    path: '/',
    maxAge: DRAFT_DAYS * 86_400,
  });
}

export function clearDraftCookie(response: NextResponse, request: NextRequest) {
  response.cookies.set(nameFor(request), '', {
    httpOnly: true,
    secure: secure(request),
    sameSite: 'strict',
    path: '/',
    maxAge: 0,
  });
}
