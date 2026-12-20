import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test, visitorAddress } from './fixtures';
import { expectAccessible, useTheme, watchForProblems } from './helpers';

/**
 * Early access (D-134): the list people and businesses join before BUKU opens. These run against
 * the in-memory store (EARLY_ACCESS_TEST_STORE, never on the live site) with no bot check; the
 * real store (D1) and the bot check have their own tests (test/early-access.test.ts).
 */

const email = (who: string) => `${who}.${randomBytes(4).toString('hex')}@example.com`;

/** The step flow's own buttons and progress. */
const go = (page: Page) => page.getByRole('button', { name: 'Continue' }).click();
const progress = (page: Page) => page.getByRole('progressbar', { name: 'Your progress' });
/** One-tap answers are radios inside their labels: a tap (on the label) chooses and moves on. */
const tap = (page: Page, answer: string) => page.getByText(answer, { exact: true }).click();

/** From the start to the plan question, as a business with only what's needed. */
async function toPlan(page: Page) {
  await go(page);
  await page.getByLabel('What’s your business called?').fill('Happy Tails');
  await go(page);
  await tap(page, 'Barbershop');
  await expect(page.getByText('How many branches do you have?')).toBeVisible();
  await go(page);
  await expect(page.getByText('Which plan would you consider?')).toBeVisible();
}

test.describe('Early access', () => {
  test('a business joins one question at a time: its details, its yes, and a clear “you’re on the list”', async ({
    page,
  }) => {
    const problems = await watchForProblems(page);
    const address = email('owner');
    await page.goto('/early-access?source=e2e');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Be first when BUKU opens.');
    await expect(progress(page)).toHaveAttribute('aria-valuetext', 'Step 1 of 9');
    // A business is who BUKU needs first: its answer is already chosen, and a tap moves on.
    await expect(page.getByRole('radio', { name: /I run a business/ })).toBeChecked();
    await page.getByText('I run a business').click();

    const businessName = page.getByLabel('What’s your business called?');
    await businessName.fill('Happy Tails Clinic');
    await go(page);
    await tap(page, 'Veterinary clinic');
    await expect(page.getByText('How many branches do you have?')).toBeVisible();
    // Back keeps what was answered.
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(businessName).toHaveValue('Happy Tails Clinic');
    await go(page);
    await go(page); // the kind stays chosen
    await expect(progress(page)).toHaveAttribute('aria-valuetext', 'Step 4 of 9');
    await tap(page, '2 to 5');
    await tap(page, 'Network');
    await page.getByLabel('City').fill('Lahore');
    await go(page);
    await page.getByLabel('Who should we ask for?').fill('Hina Qureshi');
    await go(page);
    await page.getByLabel('Email', { exact: true }).fill(address.toUpperCase());
    await page.getByLabel('WhatsApp number').fill('+92 300 123-4567');
    await go(page);

    await expect(progress(page)).toHaveAttribute('aria-valuetext', 'Step 9 of 9');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Join the early-access list' }).click();
    const done = page.getByRole('status').filter({ hasText: 'You’re on the list' });
    await expect(done.getByRole('heading', { name: 'You’re on the list' })).toBeVisible();
    // The email as it's kept (lowercase), and the city the business named.
    await expect(done).toContainText(`We’ll email ${address} when BUKU opens in Lahore.`);
    await expect(done).toContainText('help you set up');
    expect(problems).toEqual([]);
  });

  test('the plan chosen on the pricing page comes along, and nothing else does', async ({ page }) => {
    await page.goto('/early-access?as=business&plan=professional&source=pricing');
    await toPlan(page);
    await expect(page.getByRole('radio', { name: /^Professional/ })).toBeChecked();
    await page.goto('/early-access?plan=<script>');
    await toPlan(page);
    await expect(page.getByRole('radio', { name: /^Not sure yet/ })).toBeChecked();
  });

  test('someone who books answers only a city, an email and their yes', async ({ page }) => {
    await page.goto('/early-access?as=customer');
    await expect(page.getByRole('radio', { name: /I book appointments/ })).toBeChecked();
    await expect(progress(page)).toHaveAttribute('aria-valuetext', 'Step 1 of 4');
    await page.getByText('I book appointments').click();
    await page.getByLabel('City').fill('Karachi');
    await go(page);
    await page.getByLabel('Email', { exact: true }).fill(email('booker'));
    await expect(page.getByLabel('WhatsApp number')).toHaveCount(0);
    await expect(page.getByLabel('What’s your business called?')).toHaveCount(0);
    await go(page);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Join the early-access list' }).click();
    await expect(page.getByRole('heading', { name: 'You’re on the list' })).toBeVisible();
  });

  test('starts in the visitor’s own country, as the host tells it, and in Pakistan otherwise', async ({
    page,
  }) => {
    await page.setExtraHTTPHeaders({ 'cf-ipcountry': 'GB' });
    await page.goto('/early-access?as=customer');
    await page.getByText('I book appointments').click();
    await expect(page.getByLabel('Country')).toHaveValue('GB');
    await page.setExtraHTTPHeaders({ 'cf-ipcountry': 'T1' }); // Tor: no country
    await page.goto('/early-access?as=customer');
    await page.getByText('I book appointments').click();
    await expect(page.getByLabel('Country')).toHaveValue('PK');
  });

  test('each step says what’s wrong in plain words, next to the field, before anything is sent', async ({
    page,
  }) => {
    const sent: string[] = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/api/early-access')) sent.push(r.method());
    });
    await page.goto('/early-access');
    await go(page);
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
    await tap(page, 'Barbershop');
    await expect(page.getByText('How many branches do you have?')).toBeVisible();
    await go(page);
    await go(page);
    await go(page); // no city yet
    await expect(page.getByLabel('City')).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('City').fill('Lahore');
    await go(page);
    const name = page.getByLabel('Who should we ask for?');
    await name.fill('Hina 😀');
    await go(page);
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await name.fill('Hina Qureshi');
    await go(page);
    await page.getByLabel('Email', { exact: true }).fill('not an email');
    await page.getByLabel('WhatsApp number').fill('0300-1234567');
    await go(page);
    await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('WhatsApp number')).toHaveAttribute('aria-invalid', 'true');
    // The first one to fix gets the focus.
    await expect(page.getByLabel('Email', { exact: true })).toBeFocused();
    await page.getByLabel('Email', { exact: true }).fill(email('fix'));
    await page.getByLabel('WhatsApp number').fill('');
    await go(page);
    await page.getByRole('button', { name: 'Join the early-access list' }).click();
    await expect(page.getByText('Tick this')).toBeVisible();
    expect(sent).toEqual([]);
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

  test('passes WCAG 2.2 AA, light and dark, on the first question, the one-tap answers and the fields', async ({
    page,
    context,
    baseURL,
  }) => {
    await page.goto('/early-access');
    await expectAccessible(page);
    await page.getByText('I run a business').click();
    await page.getByLabel('What’s your business called?').fill('Happy Tails');
    await go(page);
    await expect(page.getByText('What kind of business is it?')).toBeVisible();
    await page.waitForTimeout(500); // the step has settled
    await expectAccessible(page);
    await useTheme(context, 'dark', baseURL!);
    await page.goto('/early-access?as=customer');
    await page.getByText('I book appointments').click();
    await expect(page.getByLabel('City')).toBeVisible();
    await page.waitForTimeout(500);
    await expectAccessible(page);
  });
});
