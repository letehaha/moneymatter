import { SUBSCRIPTION_FREQUENCIES, SUBSCRIPTION_TYPES } from '@bt/shared/types';
import { until } from '@common/helpers';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import BrandLogos from '@models/brand-logos.model';
import { PNG_1X1_DATA_URL } from '@tests/fixtures/logo-images';
import * as helpers from '@tests/helpers';
import { getLogoDevSearchMock, LOGO_DEV_SEARCH_URL_REGEX } from '@tests/mocks/logo-dev/mock-api';
import { HttpResponse, http } from 'msw';

const upload = async ({ id }: { id: string }) => {
  await helpers.updateSubscription({ id, logoImage: PNG_1X1_DATA_URL, raw: true });
  return (await helpers.getSubscriptionById({ id, raw: true })).logoImageId!;
};

// A bill needs only a name/frequency/startDate (no amount), keeping these logo
// tests focused on the logo fields.
const buildBillPayload = (
  overrides: {
    name?: string;
    logoDomain?: string | null;
    logoInitials?: string | null;
    logoColor?: string | null;
    expectedAmount?: number;
    expectedCurrencyCode?: string;
  } = {},
) => ({
  name: 'Rent',
  type: SUBSCRIPTION_TYPES.bill,
  frequency: SUBSCRIPTION_FREQUENCIES.monthly,
  startDate: '2024-01-01',
  ...overrides,
});

const waitForAutoLogo = async ({ id }: { id: string }) => {
  await until(
    async () => {
      const fetched = await helpers.getSubscriptionById({ id, raw: true });
      return fetched.logoSource === 'auto';
    },
    { timeout: 10_000, interval: 200 },
  );
  return helpers.getSubscriptionById({ id, raw: true });
};

// ---------------------------------------------------------------------------
// POST /api/subscriptions  – logoDomain field (manual logo at creation time)
// ---------------------------------------------------------------------------

describe('Subscription POST logoDomain', () => {
  it('creates with logoDomain and stamps logoSource as manual', async () => {
    const created = await helpers.createSubscription({
      ...buildBillPayload({ name: 'Netflix', logoDomain: 'netflix.com' }),
      raw: true,
    });

    expect(created.logoDomain).toBe('netflix.com');
    expect(created.logoSource).toBe('manual');
  });

  it('treats null logoDomain on create as a no-op (resolver keeps ownership)', async () => {
    const created = await helpers.createSubscription({
      ...buildBillPayload({ name: 'Rent', logoDomain: null }),
      raw: true,
    });

    expect(created.logoDomain).toBeNull();
    // Nothing was stored to clear, so no 'manual' stamp – the background
    // resolver stays free to fill this logo in later.
    expect(created.logoSource).not.toBe('manual');
  });
});

// ---------------------------------------------------------------------------
// PUT /api/subscriptions/:id  – logoDomain field
// ---------------------------------------------------------------------------

describe('Subscription PUT logoDomain', () => {
  it('sets logoDomain and stamps logoSource as manual', async () => {
    const sub = await helpers.createSubscription({ ...buildBillPayload({ name: 'Spotify' }), raw: true });

    const updated = await helpers.updateSubscription({ id: sub.id, logoDomain: 'spotify.com', raw: true });

    expect(updated.logoDomain).toBe('spotify.com');
    expect(updated.logoSource).toBe('manual');
  });

  it('accepts null logoDomain and stamps logoSource as manual (explicit no-logo)', async () => {
    const sub = await helpers.createSubscription({
      ...buildBillPayload({ name: 'Hulu', logoDomain: 'hulu.com' }),
      raw: true,
    });

    const updated = await helpers.updateSubscription({ id: sub.id, logoDomain: null, raw: true });

    expect(updated.logoDomain).toBeNull();
    expect(updated.logoSource).toBe('manual');
  });

  it('leaves logo fields untouched when logoDomain is not included in the payload', async () => {
    const sub = await helpers.createSubscription({
      ...buildBillPayload({ name: 'Disney', logoDomain: 'disney.com' }),
      raw: true,
    });

    // Update a different field – logo fields must remain unchanged.
    const updated = await helpers.updateSubscription({ id: sub.id, name: 'Disney Plus', raw: true });

    expect(updated.logoDomain).toBe('disney.com');
    expect(updated.logoSource).toBe('manual');
  });

  it('returns 404 for a subscription that does not exist', async () => {
    const res = await helpers.updateSubscription({
      id: generateRandomRecordId(),
      logoDomain: 'example.com',
      raw: false,
    });

    expect(res.statusCode).toBe(ERROR_CODES.NotFoundError);
  });

  it("returns 404 when a different user tries to set another user's logoDomain", async () => {
    const sub = await helpers.createSubscription({ ...buildBillPayload({ name: 'LogoCrossUserGuard' }), raw: true });

    const handle = await helpers.signUpSecondUser();
    const response = await helpers.asUser({
      cookies: handle.cookies,
      fn: () => helpers.updateSubscription({ id: sub.id, logoDomain: 'hijack.com', raw: false }),
    });
    expect(response.statusCode).toBe(ERROR_CODES.NotFoundError);
  });
});

// ---------------------------------------------------------------------------
// POST /api/subscriptions/:id/reset-logo
// ---------------------------------------------------------------------------

describe('Subscription reset-logo', () => {
  it('clears logoDomain and logoSource back to null', async () => {
    const sub = await helpers.createSubscription({
      ...buildBillPayload({ name: 'Apple', logoDomain: 'apple.com' }),
      raw: true,
    });

    const reset = await helpers.resetSubscriptionLogo({ id: sub.id, raw: true });

    expect(reset.logoDomain).toBeNull();
    expect(reset.logoSource).toBeNull();
  });

  it('is idempotent – resetting a subscription that already has no logo succeeds', async () => {
    const sub = await helpers.createSubscription({ ...buildBillPayload({ name: 'No Logo Bill' }), raw: true });

    const reset = await helpers.resetSubscriptionLogo({ id: sub.id, raw: true });

    expect(reset.logoDomain).toBeNull();
    expect(reset.logoSource).toBeNull();
  });

  it('returns 404 for a subscription that does not exist', async () => {
    const res = await helpers.resetSubscriptionLogo({ id: generateRandomRecordId(), raw: false });

    expect(res.statusCode).toBe(ERROR_CODES.NotFoundError);
  });
});

// ---------------------------------------------------------------------------
// Auto-resolution via the logo.dev provider (cache miss). The read-path
// cache-apply never searches the provider, so only this test proves the
// subscription enqueue wiring and the resolver's normalizePayeeName fallback.
// ---------------------------------------------------------------------------

describe('Subscription logo auto-resolution', () => {
  it('resolves from the logo.dev provider and writes the result back to the cache on a cache miss', async () => {
    global.mswMockServer.use(
      getLogoDevSearchMock({
        results: [{ name: 'Figma', domain: 'figma.com', logoUrl: 'https://img.logo.dev/figma.com' }],
      }),
    );

    const sub = await helpers.createSubscription({ ...buildBillPayload({ name: 'Figma' }), raw: true });

    await until(
      async () => {
        const fetched = await helpers.getSubscriptionById({ id: sub.id, raw: true });
        return fetched.logoSource !== null;
      },
      { timeout: 10_000, interval: 200 },
    );

    const resolved = await helpers.getSubscriptionById({ id: sub.id, raw: true });
    expect(resolved.logoDomain).toBe('figma.com');
    expect(resolved.logoSource).toBe('auto');

    const cached = await BrandLogos.findOne({ where: { normalizedName: 'figma' } });
    expect(cached?.domain).toBe('figma.com');
  });

  it('records no logo when no provider result matches the name exactly', async () => {
    global.mswMockServer.use(
      getLogoDevSearchMock({
        results: [
          { name: 'Phone.com Inc', domain: 'phone.com', logoUrl: null },
          { name: 'Phonebooth', domain: 'phonebooth.com', logoUrl: null },
        ],
      }),
    );

    const sub = await helpers.createSubscription({ ...buildBillPayload({ name: 'Phone' }), raw: true });
    const resolved = await waitForAutoLogo({ id: sub.id });

    expect(resolved.logoDomain).toBeNull();
    expect(await BrandLogos.findOne({ where: { normalizedName: 'phone' } })).toBeNull();
  });

  it('accepts an exact name match even when it is not the top result', async () => {
    global.mswMockServer.use(
      getLogoDevSearchMock({
        results: [
          { name: 'Miro Board Tools', domain: 'miroboard.example', logoUrl: null },
          { name: 'Miro', domain: 'miro.com', logoUrl: null },
        ],
      }),
    );

    const sub = await helpers.createSubscription({ ...buildBillPayload({ name: 'Miro' }), raw: true });
    const resolved = await waitForAutoLogo({ id: sub.id });

    expect(resolved.logoDomain).toBe('miro.com');
  });
});

// ---------------------------------------------------------------------------
// A linked payee's logo takes precedence over a lookup by the subscription name.
// ---------------------------------------------------------------------------

const createPayeeWithLogo = () =>
  helpers.createPayee({
    payload: helpers.buildPayeePayload({ name: 'Kyivstar', logoDomain: 'kyivstar.ua' }),
    raw: true,
  });

describe('Subscription logo from linked payee', () => {
  it("uses the payee's logo without searching by the subscription name", async () => {
    const searchedQueries: string[] = [];
    global.mswMockServer.use(
      http.get(LOGO_DEV_SEARCH_URL_REGEX, ({ request }) => {
        searchedQueries.push(new URL(request.url).searchParams.get('q') ?? '');
        return HttpResponse.json([{ name: 'Phone', domain: 'phone.com', logo_url: null }]);
      }),
    );
    const payee = await createPayeeWithLogo();

    const sub = await helpers.createSubscription({
      ...buildBillPayload({ name: 'Phone' }),
      payeeId: payee.id,
      raw: true,
    });
    const resolved = await waitForAutoLogo({ id: sub.id });

    expect(resolved.logoDomain).toBe('kyivstar.ua');
    expect(searchedQueries).not.toContain('Phone');
    expect(await BrandLogos.findOne({ where: { normalizedName: 'phone' } })).toBeNull();
  });

  it('prefers the payee logo over a cached logo for the subscription name', async () => {
    await BrandLogos.create({ normalizedName: 'mobile plan', domain: 'mobileplan.com', source: 'seed' });
    const payee = await createPayeeWithLogo();

    const sub = await helpers.createSubscription({
      ...buildBillPayload({ name: 'Mobile Plan' }),
      payeeId: payee.id,
      raw: true,
    });
    const resolved = await waitForAutoLogo({ id: sub.id });

    expect(resolved.logoDomain).toBe('kyivstar.ua');
  });

  it('re-resolves an automatic logo when a payee is linked later', async () => {
    await BrandLogos.create({ normalizedName: 'gym pass', domain: 'gympass.com', source: 'seed' });
    const sub = await helpers.createSubscription({ ...buildBillPayload({ name: 'Gym Pass' }), raw: true });
    expect((await helpers.getSubscriptionById({ id: sub.id, raw: true })).logoDomain).toBe('gympass.com');

    const payee = await createPayeeWithLogo();
    await helpers.updateSubscription({ id: sub.id, payeeId: payee.id, raw: true });
    const resolved = await waitForAutoLogo({ id: sub.id });

    expect(resolved.logoDomain).toBe('kyivstar.ua');
  });
});

// ---------------------------------------------------------------------------
// Synchronous read-path cache surfacing
//
// A subscription whose normalized name already has a BrandLogos row must surface
// the cached logo on the FIRST read – the GET handler applies cache hits in-band
// before responding, rather than only after the async worker runs a request
// later. This mirrors the payee read-path behavior; the bug being guarded
// against is the read paths diverging (subscriptions returning logoDomain: null
// on first read while payees surfaced it immediately).
// ---------------------------------------------------------------------------

describe('Subscription read-path cache surfacing', () => {
  it('surfaces a cached logo on the first GET /subscriptions/:id (no polling)', async () => {
    await BrandLogos.create({
      normalizedName: 'notion',
      domain: 'notion.so',
      brandName: 'Notion',
      source: 'seed',
    });

    const created = await helpers.createSubscription({ ...buildBillPayload({ name: 'Notion' }), raw: true });

    // First read, no `until`: the in-band cache-apply must have stamped the logo.
    const fetched = await helpers.getSubscriptionById({ id: created.id, raw: true });
    expect(fetched.logoSource).toBe('auto');
    expect(fetched.logoDomain).toBe('notion.so');
  });

  it('surfaces a cached logo on the first GET /subscriptions list (no polling)', async () => {
    await BrandLogos.create({
      normalizedName: 'linear',
      domain: 'linear.app',
      brandName: 'Linear',
      source: 'seed',
    });

    const created = await helpers.createSubscription({ ...buildBillPayload({ name: 'Linear' }), raw: true });

    const list = await helpers.getSubscriptions({ raw: true });
    const item = list.find((s) => s.id === created.id);
    expect(item?.logoSource).toBe('auto');
    expect(item?.logoDomain).toBe('linear.app');
  });
});

// ---------------------------------------------------------------------------
// Custom monogram (logoInitials + logoColor) – the alternative to a brand logo
// ---------------------------------------------------------------------------

describe('Subscription monogram', () => {
  describe('POST /subscriptions', () => {
    it('creates with logoInitials + logoColor and stamps logoSource as manual', async () => {
      const created = await helpers.createSubscription({
        ...buildBillPayload({ name: 'Rent', logoInitials: 'RE', logoColor: '#7355be' }),
        raw: true,
      });

      expect(created.logoInitials).toBe('RE');
      expect(created.logoColor).toBe('#7355be');
      expect(created.logoDomain).toBeNull();
      expect(created.logoSource).toBe('manual');

      const fetched = await helpers.getSubscriptionById({ id: created.id, raw: true });
      expect(fetched.logoInitials).toBe('RE');
      expect(fetched.logoColor).toBe('#7355be');
      expect(fetched.logoDomain).toBeNull();
      expect(fetched.logoSource).toBe('manual');
    });

    it('normalizes logoColor to lowercase', async () => {
      const created = await helpers.createSubscription({
        ...buildBillPayload({ name: 'Upper Hex', logoInitials: 'UH', logoColor: '#7355BE' }),
        raw: true,
      });

      expect(created.logoColor).toBe('#7355be');
    });

    it('accepts two family ZWJ emoji whose UTF-16 length exceeds 16', async () => {
      // Each family emoji is 7 code points (11 UTF-16 units); two of them are 2
      // graphemes / 14 code points, which fits VARCHAR(16) – Postgres counts
      // code points, so a UTF-16-based length cap would wrongly reject this.
      const initials = '👨‍👩‍👧‍👦👨‍👩‍👧‍👦';
      const created = await helpers.createSubscription({
        ...buildBillPayload({ name: 'Two Families', logoInitials: initials }),
        raw: true,
      });

      expect(created.logoInitials).toBe(initials);

      const fetched = await helpers.getSubscriptionById({ id: created.id, raw: true });
      expect(fetched.logoInitials).toBe(initials);
    });

    it('returns 422 when logoDomain and logoInitials are both set', async () => {
      const res = await helpers.createSubscription({
        ...buildBillPayload({ name: 'Both Logos', logoDomain: 'netflix.com', logoInitials: 'NF' }),
        raw: false,
      });

      expect(res.statusCode).toBe(ERROR_CODES.ValidationError);
    });
  });

  describe('PUT /subscriptions/:id', () => {
    it('sets a monogram and clears an existing logoDomain', async () => {
      const sub = await helpers.createSubscription({
        ...buildBillPayload({ name: 'Corner Gym', logoDomain: 'gym.example' }),
        raw: true,
      });

      const updated = await helpers.updateSubscription({
        id: sub.id,
        logoInitials: 'CG',
        logoColor: '#22c55e',
        raw: true,
      });

      expect(updated.logoInitials).toBe('CG');
      expect(updated.logoColor).toBe('#22c55e');
      expect(updated.logoDomain).toBeNull();
      expect(updated.logoSource).toBe('manual');
    });

    it('clears the monogram when a brand domain is picked', async () => {
      const sub = await helpers.createSubscription({
        ...buildBillPayload({ name: 'Switcheroo', logoInitials: 'SW', logoColor: '#ef4444' }),
        raw: true,
      });

      const updated = await helpers.updateSubscription({ id: sub.id, logoDomain: 'netflix.com', raw: true });

      expect(updated.logoDomain).toBe('netflix.com');
      expect(updated.logoInitials).toBeNull();
      expect(updated.logoColor).toBeNull();
      expect(updated.logoSource).toBe('manual');
    });

    it('keeps the monogram on an unrelated update, recolors it, then clears it when logoInitials is null', async () => {
      const sub = await helpers.createSubscription({
        ...buildBillPayload({ name: 'Keep Mono', logoInitials: 'KM', logoColor: '#7355be' }),
        raw: true,
      });

      const renamed = await helpers.updateSubscription({ id: sub.id, name: 'Keep Mono Renamed', raw: true });
      expect(renamed.logoInitials).toBe('KM');
      expect(renamed.logoColor).toBe('#7355be');
      expect(renamed.logoSource).toBe('manual');

      const recolored = await helpers.updateSubscription({ id: sub.id, logoColor: '#0ea5e9', raw: true });
      expect(recolored.logoColor).toBe('#0ea5e9');
      expect(recolored.logoInitials).toBe('KM');

      const cleared = await helpers.updateSubscription({ id: sub.id, logoInitials: null, raw: true });
      expect(cleared.logoInitials).toBeNull();
      expect(cleared.logoColor).toBeNull();
      expect(cleared.logoSource).toBe('manual');
    }, 60_000);

    it('keeps the monogram when logoDomain is explicitly cleared', async () => {
      // Domain and initials are asymmetric on purpose: setting a domain evicts
      // the monogram, but clearing the (already null) domain must not touch it.
      const sub = await helpers.createSubscription({
        ...buildBillPayload({ name: 'Mono Survives', logoInitials: 'MS', logoColor: '#7355be' }),
        raw: true,
      });

      const updated = await helpers.updateSubscription({ id: sub.id, logoDomain: null, raw: true });

      expect(updated.logoDomain).toBeNull();
      expect(updated.logoInitials).toBe('MS');
      expect(updated.logoColor).toBe('#7355be');
    });

    it('returns 422 when the payload carries both logoDomain and logoInitials', async () => {
      const sub = await helpers.createSubscription({ ...buildBillPayload({ name: 'Both On Update' }), raw: true });

      const res = await helpers.updateSubscription({
        id: sub.id,
        logoDomain: 'netflix.com',
        logoInitials: 'NF',
        raw: false,
      });

      expect(res.statusCode).toBe(ERROR_CODES.ValidationError);
    });
  });

  describe('read paths', () => {
    it('returns the monogram fields on GET /subscriptions and GET /subscriptions/upcoming', async () => {
      const created = await helpers.createSubscription({
        ...buildBillPayload({
          name: 'Listed Mono',
          logoInitials: 'LM',
          logoColor: '#7355be',
          expectedAmount: 12.5,
          expectedCurrencyCode: global.BASE_CURRENCY_CODE,
        }),
        raw: true,
      });

      const list = await helpers.getSubscriptions({ raw: true });
      const listed = list.find((s) => s.id === created.id);
      expect(listed?.logoInitials).toBe('LM');
      expect(listed?.logoColor).toBe('#7355be');

      const upcoming = await helpers.getUpcomingPayments({ raw: true });
      const upcomingItem = upcoming.find((payment) => payment.subscriptionId === created.id);
      expect(upcomingItem?.logoInitials).toBe('LM');
      expect(upcomingItem?.logoColor).toBe('#7355be');
    });
  });

  describe('POST /subscriptions/:id/reset-logo', () => {
    it('clears initials and color and lets auto-resolution re-run', async () => {
      await BrandLogos.create({
        normalizedName: 'twilio',
        domain: 'twilio.com',
        brandName: 'Twilio',
        source: 'seed',
      });

      const sub = await helpers.createSubscription({
        ...buildBillPayload({ name: 'Twilio', logoInitials: 'TW', logoColor: '#7355be' }),
        raw: true,
      });
      expect(sub.logoSource).toBe('manual');

      const reset = await helpers.resetSubscriptionLogo({ id: sub.id, raw: true });
      expect(reset.logoInitials).toBeNull();
      expect(reset.logoColor).toBeNull();
      expect(reset.logoDomain).toBeNull();
      expect(reset.logoSource).toBeNull();

      await until(
        async () => {
          const fetched = await helpers.getSubscriptionById({ id: sub.id, raw: true });
          return fetched.logoSource === 'auto';
        },
        { timeout: 10_000, interval: 200 },
      );

      const reResolved = await helpers.getSubscriptionById({ id: sub.id, raw: true });
      expect(reResolved.logoDomain).toBe('twilio.com');
      expect(reResolved.logoInitials).toBeNull();
    });
  });
});

describe('Subscription logo icon and image slots', () => {
  it('stores icon and image logos and deletes the image on replace, clear, reset and delete', async () => {
    const gym = await helpers.createSubscription({
      ...buildBillPayload({ name: 'Gym' }),
      logoIcon: 'food-24-regular',
      logoColor: '#7355be',
      raw: true,
    });
    expect(gym).toMatchObject({ logoIcon: 'food-24-regular', logoColor: '#7355be', logoSource: 'manual' });

    const netflix = await helpers.createSubscription({
      ...buildBillPayload({ name: 'Netflix', logoDomain: 'netflix.com' }),
      raw: true,
    });
    const withIcon = await helpers.updateSubscription({ id: netflix.id, logoIcon: 'food-24-regular', raw: true });
    expect(withIcon).toMatchObject({ logoIcon: 'food-24-regular', logoDomain: null });

    const threeNull = await helpers.updateSubscription({
      id: netflix.id,
      logoDomain: null,
      logoInitials: null,
      logoIcon: null,
      raw: false,
    });
    expect(threeNull.statusCode).toBe(200);
    expect(await helpers.getSubscriptionById({ id: netflix.id, raw: true })).toMatchObject({
      logoDomain: null,
      logoInitials: null,
      logoIcon: null,
    });

    const created = await helpers.createSubscription({
      ...buildBillPayload({ name: 'Uploaded' }),
      logoImage: PNG_1X1_DATA_URL,
      raw: true,
    });
    const stored = await helpers.getSubscriptionById({ id: created.id, raw: true });
    expect(stored).toMatchObject({ logoDomain: null, logoInitials: null, logoIcon: null, logoSource: 'manual' });
    expect(await helpers.isLogoImageStored({ id: stored.logoImageId! })).toBe(true);

    const replacedId = await upload({ id: created.id });
    expect(replacedId).not.toBe(stored.logoImageId);
    expect(await helpers.isLogoImageStored({ id: stored.logoImageId! })).toBe(false);

    // Shipped iOS builds remove a logo by nulling the three non-image slots.
    await helpers.updateSubscription({
      id: created.id,
      logoDomain: null,
      logoInitials: null,
      logoIcon: null,
      raw: true,
    });
    expect((await helpers.getSubscriptionById({ id: created.id, raw: true })).logoImageId).toBeNull();
    expect(await helpers.isLogoImageStored({ id: replacedId })).toBe(false);

    await helpers.updateSubscription({ id: created.id, logoInitials: 'UP', logoColor: '#7355be', raw: true });
    const resetId = await upload({ id: created.id });
    expect(await helpers.getSubscriptionById({ id: created.id, raw: true })).toMatchObject({
      logoImageId: resetId,
      logoInitials: null,
      logoColor: null,
      logoIcon: null,
    });

    const gymImageId = await upload({ id: gym.id });
    expect(await helpers.getSubscriptionById({ id: gym.id, raw: true })).toMatchObject({
      logoImageId: gymImageId,
      logoIcon: null,
      logoColor: null,
    });

    await helpers.resetSubscriptionLogo({ id: created.id, raw: true });
    expect((await helpers.getSubscriptionById({ id: created.id, raw: true })).logoImageId).toBeNull();
    expect(await helpers.isLogoImageStored({ id: resetId })).toBe(false);

    // Reset enqueues a resolver pass that would write 'auto' over an upload it raced.
    await waitForAutoLogo({ id: created.id });
    const deletedId = await upload({ id: created.id });
    const reuploaded = await helpers.getSubscriptionById({ id: created.id, raw: true });
    expect(reuploaded.logoSource).toBe('manual');
    expect(reuploaded.logoImageId).not.toBeNull();

    await helpers.deleteSubscription({ id: created.id, raw: true });
    expect(await helpers.isLogoImageStored({ id: deletedId })).toBe(false);
  }, 30000);
});
