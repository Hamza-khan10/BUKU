import { describe, expect, it } from 'vitest';
import { detailsOf, stepOf, stepProblems, stepsFor } from '../src/features/early-access/steps';

/** The early-access flow (D-134): one question at a time, each checked by the server's own rules. */
describe('Early-access steps', () => {
  it('a business answers about the business first and about themselves last; someone who books, only what’s needed', () => {
    expect(stepsFor('business').map((s) => s.id)).toEqual([
      'who',
      'business',
      'kind',
      'branches',
      'plan',
      'where',
      'name',
      'contact',
      'confirm',
    ]);
    expect(stepsFor('customer').map((s) => s.id)).toEqual(['who', 'where', 'contact', 'confirm']);
  });

  it('a step is held up only by its own answers, never by questions still to come', () => {
    const business = stepsFor('business');
    const named = business.find((s) => s.id === 'business')!;
    expect(stepProblems(named, 'business', {}, false, {})).toEqual({ businessName: expect.any(String) });
    expect(stepProblems(named, 'business', { businessName: 'Happy Tails' }, false, {})).toEqual({});
    const contact = business.find((s) => s.id === 'contact')!;
    expect(
      Object.keys(stepProblems(contact, 'business', { email: 'nope', whatsapp: '0300' }, false, {})).sort(),
    ).toEqual(['email', 'whatsapp']);
    // An optional answer left empty is fine.
    expect(stepProblems(contact, 'business', { email: 'a@example.com', whatsapp: ' ' }, false, {})).toEqual(
      {},
    );
    const confirm = business.find((s) => s.id === 'confirm')!;
    expect(stepProblems(confirm, 'business', {}, false, {})).toEqual({ consent: expect.any(String) });
  });

  it('sends only what this kind of person is asked, and optional answers only when given', () => {
    const values = { email: 'a@example.com', city: 'Lahore', country: 'PK', businessName: 'X', whatsapp: '' };
    const customer = detailsOf('customer', values, true, { source: 'e2e', utmSource: undefined });
    expect(customer).toEqual({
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
    expect(stepsFor('customer')[stepOf('customer', ['name'])]!.id).toBe('contact');
    // Nothing recognised: the last step, where the answer is sent from.
    expect(stepsFor('customer')[stepOf('customer', ['form'])]!.id).toBe('confirm');
  });
});
