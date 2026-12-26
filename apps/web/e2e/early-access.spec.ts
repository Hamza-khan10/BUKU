import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test, visitorAddress } from './fixtures';
import { expectAccessible, useTheme, watchForProblems } from './helpers';

/**
 * Early access (D-134, D-154): the list people and businesses join before BUKU opens, filled in
 * like an app, one screen at a time, and saved as it goes from the email on. These run against the
 * in-memory store (EARLY_ACCESS_TEST_STORE, never on the live site) with no bot check; the real
 * store (D1) and the bot check have their own tests (test/early-access.test.ts).
 */

const email = (who: string) => `${who}.${randomBytes(4).toString('hex')}@example.com`;

/** The app's own buttons and progress. */
const go = (page: Page) => page.getByRole('button', { name: 'Continue' }).click();
const progress = (page: Page) => page.getByRole('progressbar', { name: 'Your progress' });
const app = (page: Page) => page.getByRole('form', { name: 'Join the early-access list' });
/** One-tap answers are radios inside their labels: a tap (on the label) chooses and moves on. */
const tap = (page: Page, answer: string) => page.getByText(answer, { exact: true }).click();

/** The email screen: an address and the yes, then on (saving starts here). */
async function giveEmail(page: Page, address = email('visitor')) {
  await page.getByLabel('Email', { exact: true }).fill(address);
  await page.getByRole('checkbox').check();
  await go(page);
}

/** From the start to the plan question, as a business with only what's needed. */
async function toPlan(page: Page) {
  await go(page);
  await giveEmail(page);
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.getByLabel('What’s your business called?').fill('Happy Tails');
  await go(page);
  await tap(page, 'Beauty & Hair');
  await expect(page.getByText('How many branches do you have?')).toBeVisible();
  await go(page);
  await expect(page.getByText('Which plan would you consider?')).toBeVisible();
}

test.describe('Early access', () => {
  test('a business joins screen by screen, each answer saved as it’s given, to a clear “you’re on the list”', async ({
    page,
  }) => {
    const problems = await watchForProblems(page);
    const saves: string[] = [];
    page.on('response', (r) => {
      if (r.url().endsWith('/api/early-access/draft'))
        saves.push(`${r.request().method()} ${String(r.status())}`);
    });
    const address = email('owner');
    await page.goto('/early-access?source=e2e');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Be first when BUKU opens.');
    await expect(progress(page)).toHaveAttribute('aria-valuetext', 'Step 1 of 9');
    // A business is who BUKU needs first: its answer is already chosen, and a tap moves on.
    await expect(page.getByRole('radio', { name: /I run a business/ })).toBeChecked();
    await page.getByText('I run a business').click();

    // The email and its yes come first; nothing is kept before them.
    await expect(page.getByRole('heading', { name: 'Where should we send your invite?' })).toBeVisible();
    expect(saves).toEqual([]);
    await giveEmail(page, address.toUpperCase());
    await expect(app(page).getByText('Saved', { exact: true })).toBeVisible();
    await page.getByLabel('Want help on WhatsApp?').fill('+92 300 123-4567');
    await go(page);
    const businessName = page.getByLabel('What’s your business called?');
    await businessName.fill('Happy Tails Clinic');
    await go(page);
    await tap(page, 'Pets');
    await expect(page.getByText('How many branches do you have?')).toBeVisible();
    // Back keeps what was answered.
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(businessName).toHaveValue('Happy Tails Clinic');
    await go(page);
    await go(page); // the kind stays chosen
    await expect(progress(page)).toHaveAttribute('aria-valuetext', 'Step 6 of 9');
    await tap(page, '2 to 5');
    await tap(page, 'Network');
    await page.getByLabel('City').fill('Lahore');
    await go(page);
    await page.getByLabel('Who should we ask for?').fill('Hina Qureshi');
    await expect(progress(page)).toHaveAttribute('aria-valuetext', 'Step 9 of 9');
    await page.getByRole('button', { name: 'Join the early-access list' }).click();

    const done = page.getByRole('heading', { name: 'You’re on the list' });
    await expect(done).toBeVisible();
    await expect(done).toBeFocused();
    // The email as it's kept (lowercase), and the city the business named.
    await expect(app(page)).toContainText(`We’ll email ${address} when BUKU opens in Lahore.`);
    await expect(app(page)).toContainText('help you set up');
    // Started once, then each answered screen saved (none refused along the way).
    expect(saves[0]).toBe('POST 200');
    expect(saves.filter((s) => s === 'PATCH 200').length).toBeGreaterThanOrEqual(6);
    expect(saves.filter((s) => !s.endsWith(' 200'))).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('keeps answers only after an email and a yes, only for that visitor, and only well-formed ones', async ({
    playwright,
    baseURL,
  }) => {
    const here = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { 'x-real-ip': visitorAddress(), origin: baseURL!, 'x-buku-csrf': '1' },
    });
    const start = (data: unknown) => here.post('/api/early-access/draft', { data });
    const add = (data: unknown) => here.patch('/api/early-access/draft', { data });
    const address = email('draft');

    // Nothing to add to before it starts, and no start without the yes.
    expect((await add({ city: 'Lahore' })).status()).toBe(404);
    expect((await start({ kind: 'business', email: address })).status()).toBe(400);
    const started = await start({ kind: 'business', email: address, consent: true, utmSource: 'instagram' });
    expect(started.status()).toBe(200);
    // The key to it lives in a cookie scripts can't read, kept to this site.
    expect(started.headers()['set-cookie']).toMatch(/buku_ea=[A-Za-z0-9_-]{43};.*HttpOnly.*SameSite=strict/i);

    expect((await add({ businessName: 'Happy Tails', step: 'business' })).status()).toBe(200);
    // Only what the form asks, each by the finished form's rules; the email is set only at the start.
    expect((await add({ email: 'someone.else@example.com' })).status()).toBe(400);
    expect((await add({ branches: '6-20' })).status()).toBe(400);
    expect((await add({ businessName: 'Tails 😀' })).status()).toBe(400);
    // Another site can't add to it, even with the visitor's cookie.
    expect(
      (
        await here.patch('/api/early-access/draft', { headers: { origin: 'https://evil.example' }, data: {} })
      ).status(),
    ).toBe(403);

    // Joining finishes it: the draft is gone, and so is its cookie.
    const joined = await here.post('/api/early-access', {
      data: {
        details: {
          kind: 'business',
          email: address,
          name: 'Hina Qureshi',
          businessName: 'Happy Tails',
          businessType: 'Barbershop',
          branches: '1',
          planInterest: 'not_sure',
          city: 'Lahore',
          country: 'PK',
          consent: true,
        },
      },
    });
    expect(joined.status()).toBe(200);
    expect(joined.headers()['set-cookie']).toMatch(/buku_ea=;/);
    expect((await add({ city: 'Lahore' })).status()).toBe(404);
    await here.dispose();
  });

  test('changing who’s joining after the email starts the saved answers again, as the new kind', async ({
    page,
  }) => {
    const starts: string[] = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/api/early-access/draft') && r.method() === 'POST')
        starts.push((JSON.parse(r.postData() ?? '{}') as { kind: string }).kind);
    });
    await page.goto('/early-access');
    await go(page);
    await giveEmail(page);
    await expect(page.getByLabel('Want help on WhatsApp?')).toBeVisible();
    // Back to the email: the same answer doesn't start again.
    await page.getByRole('button', { name: 'Back' }).click();
    await go(page);
    await expect(page.getByLabel('Want help on WhatsApp?')).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByText('I book appointments').click();
    // The email and the yes are still there.
    await expect(page.getByLabel('Email', { exact: true })).not.toHaveValue('');
    await go(page);
    await expect(page.getByRole('heading', { name: 'Where are you?' })).toBeVisible();
    expect(starts).toEqual(['business', 'customer']);
  });

  test('the plan chosen on the pricing page comes along, and nothing else does', async ({ page }) => {
    await page.goto('/early-access?as=business&plan=professional&source=pricing');
    await toPlan(page);
    await expect(page.getByRole('radio', { name: /^Professional/ })).toBeChecked();
    await page.goto('/early-access?plan=<script>');
    await toPlan(page);
    await expect(page.getByRole('radio', { name: /^Not sure yet/ })).toBeChecked();
  });

  test('someone who books answers only an email, their yes and a city; a name only if they like', async ({
    page,
  }) => {
    await page.goto('/early-access?as=customer');
    await expect(page.getByRole('radio', { name: /I book appointments/ })).toBeChecked();
    await expect(progress(page)).toHaveAttribute('aria-valuetext', 'Step 1 of 4');
    await page.getByText('I book appointments').click();
    await giveEmail(page, email('booker'));
    await expect(page.getByLabel('Want help on WhatsApp?')).toHaveCount(0);
    await page.getByLabel('City').fill('Karachi');
    await go(page);
    await expect(page.getByLabel('What should we call you?')).toBeVisible();
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await expect(page.getByRole('heading', { name: 'You’re on the list' })).toBeVisible();
    await expect(app(page)).toContainText('when BUKU opens in Karachi.');
  });

  test('starts in the visitor’s own country, as the host tells it, and in Pakistan otherwise', async ({
    page,
  }) => {
    await page.setExtraHTTPHeaders({ 'cf-ipcountry': 'GB' });
    await page.goto('/early-access?as=customer');
    await page.getByText('I book appointments').click();
    await giveEmail(page);
    await expect(page.getByLabel('Country')).toHaveValue('GB');
    await page.setExtraHTTPHeaders({ 'cf-ipcountry': 'T1' }); // Tor: no country
    await page.goto('/early-access?as=customer');
    await page.getByText('I book appointments').click();
    await giveEmail(page);
    await expect(page.getByLabel('Country')).toHaveValue('PK');
  });

  test('each screen says what’s wrong in plain words, next to the field, and nothing wrong is saved', async ({
    page,
  }) => {
    const sent: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/early-access')) sent.push(`${r.method()} ${r.postData() ?? ''}`);
    });
    await page.goto('/early-access');
    await go(page);
    // No email, no yes: both say so, and nothing is sent.
    await go(page);
    const emailField = page.getByLabel('Email', { exact: true });
    await expect(emailField).toHaveAttribute('aria-invalid', 'true');
    await expect(emailField).toBeFocused();
    await expect(page.getByText('Tick this so we can email you when BUKU opens.')).toBeVisible();
    await emailField.fill('not an email');
    await page.getByRole('checkbox').check();
    await go(page);
    await expect(emailField).toHaveAttribute('aria-invalid', 'true');
    expect(sent).toEqual([]);
    await emailField.fill(email('fix'));
    await go(page);

    const whatsapp = page.getByLabel('Want help on WhatsApp?');
    await whatsapp.fill('0300-1234567');
    await go(page);
    await expect(whatsapp).toHaveAttribute('aria-invalid', 'true');
    await whatsapp.fill('');
    await go(page); // optional: empty is fine
    const businessName = page.getByLabel('What’s your business called?');
    await businessName.fill('X');
    await go(page);
    await expect(businessName).toHaveAccessibleDescription(/At least 2 characters/);
    await expect(businessName).toBeFocused();
    await businessName.fill('Happy Tails');
    await go(page);
    // No kind chosen: it says so, and stays.
    await go(page);
    await expect(page.getByText('What kind of business is it?')).toBeVisible();
    await expect(page.getByText(/This is needed|At least 2 characters/)).toBeVisible();
    await tap(page, 'Beauty & Hair');
    await expect(page.getByText('How many branches do you have?')).toBeVisible();
    await go(page);
    await go(page);
    await go(page); // no city yet
    await expect(page.getByLabel('City')).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('City').fill('Lahore');
    await go(page);
    const name = page.getByLabel('Who should we ask for?');
    await name.fill('Hina 😀');
    await page.getByRole('button', { name: 'Join the early-access list' }).click();
    await expect(name).toHaveAttribute('aria-invalid', 'true');

    // What was saved: the start and the answers that passed, never the ones that didn't.
    const saved = sent.join('\n');
    expect(saved).toContain('Happy Tails');
    expect(saved).not.toContain('0300-1234567');
    expect(saved).not.toContain('"businessName":"X"');
    expect(saved).not.toContain('😀');
    expect(sent.some((s) => s.startsWith('POST {"details"'))).toBe(false);
  });

  test('the same email twice gets the same answer (nobody can learn who joined)', async ({
    request,
    baseURL,
  }) => {
    const details = { kind: 'customer', email: email('twice'), city: 'Lahore', country: 'PK', consent: true };
    const send = () =>
      request.post('/api/early-access', {
        headers: { origin: baseURL!, 'x-buku-csrf': '1' },
        data: { details },
      });
    const first = await send();
    const again = await send();
    expect(first.status()).toBe(200);
    expect(again.status()).toBe(200);
    expect(await again.json()).toEqual(await first.json());
  });

  test('takes signups only from this site’s own page, and only well-formed ones', async ({
    request,
    baseURL,
  }) => {
    const details = { kind: 'customer', email: email('api'), city: 'Lahore', country: 'PK', consent: true };
    const post = (headers: Record<string, string>, data: unknown) =>
      request.post('/api/early-access', { headers, data });

    // Without the site's own header, or from another site: refused before anything is read.
    expect((await post({ origin: baseURL! }, { details })).status()).toBe(403);
    expect((await post({ origin: 'https://evil.example', 'x-buku-csrf': '1' }, { details })).status()).toBe(
      403,
    );
    const ours = { origin: baseURL!, 'x-buku-csrf': '1' };
    // Fields that aren't asked for, or a script for a tag: refused, with the field named.
    const bad = await post(ours, { details: { ...details, utmSource: '<script>', role: 'admin' } });
    expect(bad.status()).toBe(400);
    const body = (await bad.json()) as { error: { code: string; fields: Record<string, string> } };
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(Object.keys(body.error.fields)).toContain('utmSource');
    // Far more than a signup: refused unread.
    expect((await post(ours, { details: { ...details, city: 'x'.repeat(10_000) } })).status()).toBe(413);
  });

  test('five signups an hour from one place, then a polite no', async ({ playwright, baseURL }) => {
    const here = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { 'x-real-ip': visitorAddress(), origin: baseURL!, 'x-buku-csrf': '1' },
    });
    const join = () =>
      here.post('/api/early-access', {
        data: {
          details: { kind: 'customer', email: email('many'), city: 'Lahore', country: 'PK', consent: true },
        },
      });
    for (let i = 0; i < 5; i++) expect((await join()).status()).toBe(200);
    const sixth = await join();
    expect(sixth.status()).toBe(429);
    expect(((await sixth.json()) as { error: { code: string } }).error.code).toBe('RATE_LIMITED');
    await here.dispose();
  });

  test('the bot check’s script is allowed on this page only', async ({ request }) => {
    const csp = async (path: string) =>
      (await request.get(path, { maxRedirects: 0 })).headers()['content-security-policy'] ?? '';
    expect(await csp('/early-access')).toContain('https://challenges.cloudflare.com');
    expect(await csp('/')).not.toContain('challenges.cloudflare.com');
  });

  test('reached from another page, it loads fresh, so its own policy (and the bot check) applies', async ({
    page,
  }) => {
    // The page the browser loaded itself: the one whose security policy is in force.
    const loaded = () =>
      page.evaluate(() => new URL(performance.getEntriesByType('navigation')[0]!.name).pathname);
    await page.goto('/');
    // An ordinary link stays in-app (the page isn't loaded again)…
    await page.getByRole('contentinfo').getByRole('link', { name: 'Pricing' }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/pricing');
    expect(await loaded()).toBe('/');
    // …but the way onto the list loads the page fresh, with the bot check allowed. (Every link to it
    // — header, footer, pricing — moves the way a link does: through Next.js's router. Those links
    // show only before launch, so the test moves the same way directly and runs in both modes.)
    await page.evaluate(() =>
      (window as unknown as { next: { router: { push(href: string): void } } }).next.router.push(
        '/early-access?source=header',
      ),
    );
    await expect(page).toHaveURL((url) => url.pathname === '/early-access');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Be first when BUKU opens.');
    expect(await loaded()).toBe('/early-access');
  });

  test('the app is in a phone that fits the screen, on a computer and on a phone, and never holds the page’s scroll', async ({
    page,
    context,
    isMobile,
  }) => {
    await page.goto('/early-access');
    await expect(page.getByText('Try it here: this phone works.')).toBeVisible();
    await expect(page.getByText('9:41', { exact: true })).toBeVisible();
    // The whole phone, its button included, fits in the screen below the site's header.
    const phone = page.getByRole('form', { name: 'Join the early-access list' });
    await phone.evaluate((form) => form.scrollIntoView({ block: 'center' }));
    const box = (await phone.boundingBox())!;
    const height = page.viewportSize()!.height;
    expect(box.height).toBeLessThanOrEqual(height - 64);
    const button = (await page.getByRole('button', { name: 'Continue' }).boundingBox())!;
    expect(button.y + button.height).toBeLessThanOrEqual(height);
    expect(button.height).toBeGreaterThanOrEqual(40); // still a thumb's size, scaled or not

    // A swipe (or wheel) that starts on the phone moves the page: the phone never traps it.
    await page.evaluate(() => window.scrollTo(0, 0));
    const start = (await phone.boundingBox())!;
    const x = Math.round(start.x + start.width / 2);
    const y = Math.round(Math.min(start.y + start.height / 2, height - 80));
    if (isMobile) {
      // A finger: down on the phone, up the screen, lifted (a real touch, as a phone sends it).
      const cdp = await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let step = 1; step <= 10; step++)
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: y - step * 25 }],
        });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await page.mouse.move(x, y);
      await page.mouse.wheel(0, 200);
    }
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50);
    // And the hint goes once the phone has been used.
    await page.getByText('I run a business').click();
    await expect(page.getByText('Try it here: this phone works.')).toHaveCSS('opacity', '0');
  });

  test('passes WCAG 2.2 AA, light and dark, on the first question, the email, the one-tap answers and the end', async ({
    page,
    context,
    baseURL,
  }) => {
    await page.goto('/early-access');
    await expectAccessible(page);
    await page.getByText('I run a business').click();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    await page.waitForTimeout(500); // the screen has settled
    await expectAccessible(page);
    await giveEmail(page);
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await page.getByLabel('What’s your business called?').fill('Happy Tails');
    await go(page);
    await expect(page.getByText('What kind of business is it?')).toBeVisible();
    await page.waitForTimeout(500);
    await expectAccessible(page);
    await useTheme(context, 'dark', baseURL!);
    await page.goto('/early-access?as=customer');
    await page.getByText('I book appointments').click();
    await giveEmail(page);
    await page.getByLabel('City').fill('Lahore');
    await page.waitForTimeout(500);
    await expectAccessible(page);
    await go(page);
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await expect(page.getByRole('heading', { name: 'You’re on the list' })).toBeVisible();
    await page.waitForTimeout(500);
    await expectAccessible(page);
  });
});
