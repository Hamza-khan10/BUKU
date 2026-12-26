import { describe, expect, it } from 'vitest';
import { DraftAnswers, DraftStart } from '../src/features/early-access/draft-schema';
import { businessAnswers } from '../src/features/early-access/schema';
import { answersOf, detailsOf, stepOf, stepProblems, stepsFor } from '../src/features/early-access/steps';

/**
 * The early-access app (D-134, D-154): who's joining, then the email and its yes (where saving
 * starts), then the rest, one question at a time, each checked by the server's own rules.
 */
describe('Early-access steps', () => {
  it('asks who, then the email and its yes, then the rest; someone who books, only where and a name', () => {
    expect(stepsFor('business').map((s) => s.id)).toEqual([
      'who',
      'contact',
      'whatsapp',
      'business',
      'kind',
      'branches',
      'plan',
      'where',
      'name',
    ]);
    expect(stepsFor('customer').map((s) => s.id)).toEqual(['who', 'contact', 'where', 'name']);
  });

  it('a step is held up only by its own answers, never by questions still to come', () => {
    const business = stepsFor('business');
    const contact = business.find((s) => s.id === 'contact')!;
    expect(Object.keys(stepProblems(contact, 'business', { email: 'nope' }, false, {})).sort()).toEqual([
      'consent',
      'email',
    ]);
    expect(stepProblems(contact, 'business', { email: 'a@example.com' }, true, {})).toEqual({});
    const whatsapp = business.find((s) => s.id === 'whatsapp')!;
    expect(stepProblems(whatsapp, 'business', { whatsapp: '0300' }, true, {})).toEqual({
      whatsapp: expect.any(String),
    });
    // Optional: left empty is fine.
    expect(stepProblems(whatsapp, 'business', { whatsapp: ' ' }, true, {})).toEqual({});
    const named = business.find((s) => s.id === 'business')!;
    expect(stepProblems(named, 'business', {}, true, {})).toEqual({ businessName: expect.any(String) });
    // Someone who books may leave their name out.
    const customerName = stepsFor('customer').find((s) => s.id === 'name')!;
    expect(stepProblems(customerName, 'customer', {}, true, {})).toEqual({});
  });

  it('saves what a step answered, never the email or the yes again (those started the saving)', () => {
    const [, contact, whatsapp] = stepsFor('business');
    expect(answersOf(contact!, { email: 'a@example.com', consent: 'true' })).toEqual({});
    expect(answersOf(whatsapp!, { whatsapp: ' +92 300 1234567 ' })).toEqual({ whatsapp: '+92 300 1234567' });
    expect(answersOf(whatsapp!, { whatsapp: '' })).toEqual({});
  });

  it('sends only what this kind of person is asked, and optional answers only when given', () => {
    const values = { email: 'a@example.com', city: 'Lahore', country: 'PK', businessName: 'X', whatsapp: '' };
    expect(detailsOf('customer', values, true, { source: 'e2e', utmSource: undefined })).toEqual({
      kind: 'customer',
      email: 'a@example.com',
      city: 'Lahore',
      country: 'PK',
      consent: true,
      source: 'e2e',
    });
    expect(detailsOf('business', values, true, {})).not.toHaveProperty('whatsapp');
  });

  it('a problem the server sends back leads to the step that asks for it', () => {
    expect(stepsFor('business')[stepOf('business', ['email'])]!.id).toBe('contact');
    expect(stepsFor('business')[stepOf('business', ['branches', 'city'])]!.id).toBe('branches');
    expect(stepsFor('customer')[stepOf('customer', ['name'])]!.id).toBe('name');
    // Nothing recognised: the last step, where the answer is sent from.
    expect(stepsFor('customer')[stepOf('customer', ['form'])]!.id).toBe('name');
  });
});

describe('Saved as you go: what the server takes', () => {
  it('starts only with an email, who’s joining and a clear yes', () => {
    expect(
      DraftStart.safeParse({ kind: 'business', email: ' Hina@Example.com ', consent: true }).data,
    ).toEqual({
      kind: 'business',
      email: 'hina@example.com',
      consent: true,
    });
    expect(
      DraftStart.safeParse({ kind: 'business', email: 'hina@example.com', consent: false }).success,
    ).toBe(false);
    expect(DraftStart.safeParse({ kind: 'business', email: 'hina@example.com' }).success).toBe(false);
    expect(DraftStart.safeParse({ kind: 'admin', email: 'hina@example.com', consent: true }).success).toBe(
      false,
    );
    // Nothing it doesn't ask for.
    expect(
      DraftStart.safeParse({ kind: 'business', email: 'hina@example.com', consent: true, role: 'admin' })
        .success,
    ).toBe(false);
  });

  it('takes later answers one or a few at a time, each by the finished form’s rules', () => {
    expect(DraftAnswers.safeParse({ businessName: 'Happy Tails', step: 'business' }).success).toBe(true);
    expect(DraftAnswers.safeParse({ whatsapp: '+92 300 123-4567' }).data).toEqual({
      whatsapp: '+923001234567',
    });
    expect(DraftAnswers.safeParse({ branches: '6-20' }).success).toBe(false);
    expect(DraftAnswers.safeParse({ businessName: 'Tails 😀' }).success).toBe(false);
    expect(DraftAnswers.safeParse({ email: 'other@example.com' }).success).toBe(false); // set only at the start
    expect(DraftAnswers.safeParse({ step: 'confirm' }).success).toBe(false);
  });
});

describe('What kind of business: the directory’s top-level categories (D-155)', () => {
  it('maps every kind "See your place on BUKU" offers to a group the directory has', async () => {
    const { CATEGORY_SNAPSHOT } = await import('../src/features/categories/snapshot');
    const { KIND_GROUP, KINDS_OF_BUSINESS } = await import('../src/features/early-access/kinds');
    const groups = CATEGORY_SNAPSHOT.map((group) => group.name);
    expect(groups.length).toBeGreaterThanOrEqual(10);
    for (const kind of KINDS_OF_BUSINESS) expect(groups).toContain(KIND_GROUP[kind]);
    // Every group's name is one the form and the list take as a kind of business.
    for (const group of groups) expect(businessAnswers.businessType.safeParse(group).success).toBe(true);
  });
});
