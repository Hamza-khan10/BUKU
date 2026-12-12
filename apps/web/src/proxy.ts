import { NextResponse, type NextRequest } from 'next/server';
import { canonicalRedirect } from '@/lib/http/canonical-host';
import { REQUEST_ID_HEADER, requestIdFrom } from '@/lib/http/request-id';
import { buildCsp, newNonce, originOnly } from '@/lib/security/csp';
import { siteUrl } from '@/lib/site-url';
import { webAnalyticsToken } from '@/lib/web-analytics';

/**
 * Runs before every page (not /api or static files):
 *  • a fresh nonce and the Content-Security-Policy built on it — Next.js puts
 *    the nonce on its own scripts, and no other script can run;
 *  • a request id that follows the request into the API's logs;
 *  • personal areas send signed-out visitors to sign in first, and back after.
 *    (A convenience only: the API refuses anyone without a valid session.)
 *  • the checkout page alone may load Paddle's checkout (D-119), and the early-access page
 *    alone Cloudflare's check that a person is filling it in (D-134); both always load as a
 *    fresh page, so that policy is the one in force;
 *  • on the live site, a page asked for at www. or workers.dev goes to the site's one address
 *    (D-136), and Cloudflare's visit counter may load when it's set up.
 */

const PERSONAL = ['/account', '/appointments', '/queue', '/business', '/welcome', '/start'];
const SESSION_HINTS = ['__Host-buku_s', 'buku_s'];

/**
 * Pages whose Content-Security-Policy differs from the rest of the site (Paddle's checkout,
 * Cloudflare's bot check). A browser keeps the policy of the page it first loaded, so reached by an
 * in-app navigation these pages would run under the previous page's policy, which blocks the frame
 * they need. Their in-app requests get an empty answer instead of page data, and Next.js then loads
 * them as a fresh page, with their own policy.
 */
const OWN_POLICY_PAGES = new Set(['/checkout', '/early-access']);

/**
 * Next.js's in-app navigations and prefetches: the browser says it is fetching data, not loading a
 * page. (Next.js removes its own markers of these requests before the proxy sees them; this one is
 * the browser's. A browser too old to send it gets the page as before, and the early-access form
 * reloads itself when it has to.)
 */
const isInAppRequest = (request: NextRequest) => {
  const destination = request.headers.get('sec-fetch-dest');
  return destination !== null && destination !== 'document';
};

export function proxy(request: NextRequest) {
  const moved = canonicalRedirect(
    request.nextUrl,
    request.headers.get('host'),
    siteUrl(),
    process.env.BUKU_SITE_ENV === 'production',
  );
  if (moved) return NextResponse.redirect(moved, 308);

  const { pathname, search } = request.nextUrl;

  if (OWN_POLICY_PAGES.has(pathname) && isInAppRequest(request))
    return new NextResponse(null, {
      status: 204,
      headers: { 'cache-control': 'no-store', vary: 'sec-fetch-dest' },
    });

  const personal = PERSONAL.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (personal && !SESSION_HINTS.some((name) => request.cookies.has(name))) {
    const signIn = new URL('/signin', request.url);
    signIn.searchParams.set('next', `${pathname}${search}`);
    return NextResponse.redirect(signIn);
  }

  const nonce = newNonce();
  const csp = buildCsp({
    nonce,
    dev: process.env.NODE_ENV === 'development',
    mediaOrigin: originOnly(process.env.MEDIA_ORIGIN),
    storageOrigin: originOnly(process.env.STORAGE_ORIGIN),
    payments:
      pathname === '/checkout'
        ? process.env.PADDLE_ENVIRONMENT === 'production'
          ? 'production'
          : 'sandbox'
        : undefined,
    turnstile: pathname === '/early-access',
    analytics: Boolean(webAnalyticsToken()),
  });
  const requestId = requestIdFrom(request.headers.get(REQUEST_ID_HEADER));

  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', csp);
  headers.set(REQUEST_ID_HEADER, requestId);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', csp);
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

export const config = {
  matcher: [
    {
      source:
        '/((?!api/|_next/static|_next/image|favicon.ico|icon|apple-icon|opengraph-image|manifest.webmanifest|robots.txt|sitemap.xml|llms.txt).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
