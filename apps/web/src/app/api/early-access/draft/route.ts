import { NextResponse, type NextRequest } from 'next/server';
import { clearDraftCookie, draftKeyFrom, setDraftCookie } from '@/features/early-access/draft-cookie';
import { DraftAnswers, DraftStart } from '@/features/early-access/draft-schema';
import { fieldProblems } from '@/features/early-access/schema';
import {
  earlyAccessSettings,
  hashAddress,
  newDraftKey,
  passedBotCheck,
  saveDraftAnswers,
  startDraft,
  testDraftStore,
  waitlistDb,
  type EarlyAccessSettings,
} from '@/features/early-access/server';
import { checkSameOrigin } from '@/lib/api/bff-rules';
import { errorResponse } from '@/lib/api/respond';
import { clientIpFrom } from '@/lib/http/client-ip';
import { REQUEST_ID_HEADER, requestIdFrom } from '@/lib/http/request-id';

/** A start or a few answers: anything bigger isn't one. */
const MAX_BYTES = 4 * 1024;

const ok = (requestId: string, data: Record<string, unknown>) =>
  NextResponse.json(
    { success: true, data },
    { status: 200, headers: { [REQUEST_ID_HEADER]: requestId, 'cache-control': 'no-store' } },
  );

const invalid = (requestId: string, fields: Record<string, string>) =>
  NextResponse.json(
    {
      success: false,
      error: { code: 'VALIDATION_ERROR', message: 'Please check the highlighted fields.', fields, requestId },
    },
    { status: 400, headers: { [REQUEST_ID_HEADER]: requestId, 'cache-control': 'no-store' } },
  );

/** The shared front door: only this site's own page, early access open, a small JSON body. */
async function open(
  request: NextRequest,
  requestId: string,
): Promise<{ settings: EarlyAccessSettings | 'test'; body: unknown } | NextResponse> {
  const notOurs = checkSameOrigin(request.method, request.headers, request.nextUrl.origin);
  if (notOurs) return errorResponse(requestId, notOurs.status, notOurs.code, notOurs.message);
  const settings = earlyAccessSettings();
  if (!settings)
    return errorResponse(
      requestId,
      503,
      'NOT_AVAILABLE',
      'Early access isn’t open yet. Please try again soon.',
    );
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BYTES)
    return errorResponse(requestId, 413, 'TOO_LARGE', 'That’s more than a few answers.');
  try {
    return { settings, body: JSON.parse(text) as unknown };
  } catch {
    return errorResponse(requestId, 400, 'BAD_REQUEST', 'Please try again.');
  }
}

const notSaved = (requestId: string, err: unknown) => {
  // eslint-disable-next-line no-console -- the Worker's own log: what failed and the request, never the person's details.
  console.error(
    JSON.stringify({ msg: 'early access: draft not saved', requestId, error: (err as Error).message }),
  );
  return errorResponse(
    requestId,
    503,
    'NOT_SAVED',
    'We couldn’t save that just now. Please try again in a minute.',
  );
};

/**
 * Start saving a visitor's answers (D-154): their email, who they are and their yes (to be emailed
 * about early access, and to have their answers kept as they go). The bot check comes first; from
 * one address at most five starts an hour. The visitor gets a private key (a cookie) that later
 * answers come with; whether the email is already on the list is never said.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const requestId = requestIdFrom(request.headers.get(REQUEST_ID_HEADER));
  const opened = await open(request, requestId);
  if (opened instanceof NextResponse) return opened;
  const start = DraftStart.safeParse(opened.body);
  if (!start.success) return invalid(requestId, fieldProblems(start.error));
  const { turnstileToken, ...details } = start.data;

  const ip = clientIpFrom(
    request.headers,
    process.env.WEB_CLIENT_IP_HEADER || (process.env.VERCEL ? 'x-real-ip' : undefined),
  );
  const key = newDraftKey();
  const previous = draftKeyFrom(request);
  let outcome;
  if (opened.settings === 'test') {
    outcome = testDraftStore.start(key, details, previous, ip ? hashAddress(ip, 'test') : null);
  } else {
    if (!(await passedBotCheck(opened.settings.turnstileSecret, turnstileToken, ip)))
      return errorResponse(
        requestId,
        403,
        'BOT_CHECK_FAILED',
        'Please complete the check below and try again.',
      );
    const db = await waitlistDb();
    if (!db)
      return errorResponse(
        requestId,
        503,
        'NOT_AVAILABLE',
        'Early access isn’t open yet. Please try again soon.',
      );
    try {
      outcome = await startDraft(
        db,
        details,
        key,
        previous,
        ip ? hashAddress(ip, opened.settings.hashSecret) : null,
      );
    } catch (err) {
      return notSaved(requestId, err);
    }
  }
  if (outcome === 'slow_down')
    return errorResponse(
      requestId,
      429,
      'RATE_LIMITED',
      'A few signups have come from here already. Please try again later.',
    );
  const response = ok(requestId, { saving: true });
  setDraftCookie(response, request, key);
  return response;
}

/** Save more answers to the visitor's draft, each checked as the finished form checks it. */
export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const requestId = requestIdFrom(request.headers.get(REQUEST_ID_HEADER));
  const opened = await open(request, requestId);
  if (opened instanceof NextResponse) return opened;
  const key = draftKeyFrom(request);
  if (!key) return errorResponse(requestId, 404, 'NO_DRAFT', 'Start again with your email.');
  const answers = DraftAnswers.safeParse(opened.body);
  if (!answers.success) return invalid(requestId, fieldProblems(answers.error));

  let saved: boolean;
  if (opened.settings === 'test') saved = testDraftStore.save(key, answers.data);
  else {
    const db = await waitlistDb();
    if (!db)
      return errorResponse(
        requestId,
        503,
        'NOT_AVAILABLE',
        'Early access isn’t open yet. Please try again soon.',
      );
    try {
      saved = await saveDraftAnswers(db, key, answers.data);
    } catch (err) {
      return notSaved(requestId, err);
    }
  }
  if (!saved) {
    // The draft is gone (finished, or past its time): the key is no use any more.
    const gone = errorResponse(requestId, 404, 'NO_DRAFT', 'Start again with your email.');
    clearDraftCookie(gone, request);
    return gone;
  }
  return ok(requestId, { saved: true });
}
