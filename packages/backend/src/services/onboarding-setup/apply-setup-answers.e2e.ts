import type { CategoryModel, SetupAnswers } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';

const SKIPPED: SetupAnswers = { goals: [], holdings: [], tagSets: [] };

const findCategory = ({
  categories,
  parentKey,
  key,
}: {
  categories: CategoryModel[];
  parentKey: string | null;
  key: string;
}) => {
  const parent = parentKey ? categories.find((c) => !c.parentId && c.key === parentKey) : null;
  return categories.find((c) => c.key === key && (c.parentId ?? null) === (parent?.id ?? null));
};

describe('Apply onboarding setup answers', () => {
  it('applies the answers to categories, tags, sidebar and dashboard', async () => {
    const answers: SetupAnswers = {
      goals: ['budget', 'save'],
      holdings: ['bank', 'credit', 'business'],
      tagSets: ['travel', 'business'],
    };

    const result = await helpers.applyOnboardingSetup({ answers, raw: true });
    expect(result).toEqual({ answers, completedAt: expect.any(String) });

    const categories = await helpers.getCategoriesList();
    expect(findCategory({ categories, parentKey: null, key: 'vehicle' })).toBeUndefined();
    expect(findCategory({ categories, parentKey: 'vehicle', key: 'fuel' })).toBeUndefined();
    expect(findCategory({ categories, parentKey: 'housing', key: 'mortgage' })).toBeUndefined();
    expect(findCategory({ categories, parentKey: 'income', key: 'wage-invoices' })).toBeDefined();
    expect(findCategory({ categories, parentKey: null, key: 'other' })).toBeDefined();
    expect(findCategory({ categories, parentKey: 'business', key: 'equipment' })).toBeDefined();

    const tagNames = (await helpers.getTags({ raw: true })).map((t) => t.name);
    expect(tagNames).toEqual(expect.arrayContaining(['Travel', 'Project', 'Business', 'Tax-deductible']));
    expect(tagNames).not.toContain('Need');

    const settings = await helpers.getUserSettings({ raw: true });
    expect(settings.sidebarSections).toEqual({
      portfolios: false,
      ventures: false,
      vehicles: false,
      loans: false,
      assets: false,
    });
    expect(settings.sidebarNav).toEqual({ loans: false, investments: false, venture: false });
    expect(settings.dashboard?.widgets.map((w) => w.widgetId)).toEqual([
      'balance-trend',
      'latest-records',
      'subscriptions-overview',
      'spending-categories',
      'spending-pace',
      'budget',
      'goals',
      'credit-utilization',
      'tag-analysis',
    ]);

    expect((await helpers.getOnboarding({ raw: true })).setup).toEqual(result);
  });

  it('changes nothing when every question was skipped', async () => {
    const categoriesBefore = await helpers.getCategoriesList();
    const tagsBefore = await helpers.getTags({ raw: true });
    const settingsBefore = await helpers.getUserSettings({ raw: true });

    await helpers.applyOnboardingSetup({ answers: SKIPPED, raw: true });

    expect(await helpers.getCategoriesList()).toHaveLength(categoriesBefore.length);
    expect(await helpers.getTags({ raw: true })).toHaveLength(tagsBefore.length);

    const settingsAfter = await helpers.getUserSettings({ raw: true });
    expect(settingsAfter.sidebarSections).toEqual(settingsBefore.sidebarSections);
    expect(settingsAfter.sidebarNav).toEqual(settingsBefore.sidebarNav);
    expect(settingsAfter.dashboard).toEqual(settingsBefore.dashboard);
  });

  it('keeps a category that already has records', async () => {
    const account = await helpers.createAccount({ raw: true });
    const fuel = findCategory({ categories: await helpers.getCategoriesList(), parentKey: 'vehicle', key: 'fuel' });
    await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({ accountId: account.id, categoryId: fuel!.id }),
      raw: true,
    });

    await helpers.applyOnboardingSetup({ answers: { ...SKIPPED, holdings: ['bank'] }, raw: true });

    const categories = await helpers.getCategoriesList();
    expect(findCategory({ categories, parentKey: 'vehicle', key: 'fuel' })).toBeDefined();
    expect(findCategory({ categories, parentKey: null, key: 'vehicle' })).toBeDefined();
    expect(findCategory({ categories, parentKey: 'vehicle', key: 'parking' })).toBeUndefined();
  });

  it('shows every sidebar section when every holding is picked', async () => {
    await helpers.applyOnboardingSetup({
      answers: { ...SKIPPED, holdings: ['bank', 'loans', 'invest', 'property', 'vehicle', 'venture'] },
      raw: true,
    });

    const settings = await helpers.getUserSettings({ raw: true });
    expect(settings.sidebarSections).toEqual({
      portfolios: true,
      ventures: true,
      vehicles: true,
      loans: true,
      assets: true,
    });
    expect(settings.sidebarNav).toEqual({ loans: true, investments: true, venture: true });
  });

  it('shows only the investment sections when only investments are picked', async () => {
    await helpers.applyOnboardingSetup({ answers: { ...SKIPPED, holdings: ['invest'] }, raw: true });

    const settings = await helpers.getUserSettings({ raw: true });
    expect(settings.sidebarSections).toEqual({
      portfolios: true,
      ventures: false,
      vehicles: false,
      loans: false,
      assets: false,
    });
    expect(settings.sidebarNav).toEqual({ loans: false, investments: true, venture: false });
  });

  it('keeps a priority tag that is already on a record', async () => {
    const account = await helpers.createAccount({ raw: true });
    const [transaction] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({ accountId: account.id }),
      raw: true,
    });
    const need = (await helpers.getTags({ raw: true })).find((tag) => tag.name === 'Need');
    await helpers.addTransactionsToTag({ tagId: need!.id, transactionIds: [transaction!.id], raw: true });

    await helpers.applyOnboardingSetup({ answers: { ...SKIPPED, tagSets: ['travel'] }, raw: true });

    const tagNames = (await helpers.getTags({ raw: true })).map((tag) => tag.name);
    expect(tagNames).toContain('Need');
    expect(tagNames).not.toContain('Want');
    expect(tagNames).not.toContain('Must');
    expect(tagNames).toEqual(expect.arrayContaining(['Travel', 'Project']));
  });

  it('applies only one of two concurrent requests', async () => {
    const answers: SetupAnswers = { ...SKIPPED, holdings: ['business'] };

    const responses = await Promise.all([
      helpers.applyOnboardingSetup({ answers }),
      helpers.applyOnboardingSetup({ answers }),
    ]);

    expect(responses.map((response) => response.statusCode).toSorted()).toEqual([200, ERROR_CODES.ConflictError]);
    const businessMains = (await helpers.getCategoriesList()).filter((c) => !c.parentId && c.key === 'business');
    expect(businessMains).toHaveLength(1);
  });

  it('applies for a new user who has not picked a base currency yet', async () => {
    const { cookies } = await helpers.signUpSecondUser();

    await helpers.asUser({
      cookies,
      fn: async () => {
        const response = await helpers.applyOnboardingSetup({
          answers: { ...SKIPPED, holdings: ['business'], tagSets: ['travel'] },
        });
        expect(response.statusCode).toBe(200);

        const categories = await helpers.getCategoriesList();
        expect(findCategory({ categories, parentKey: null, key: 'food' })).toBeDefined();
        expect(findCategory({ categories, parentKey: null, key: 'business' })).toBeDefined();
        expect(findCategory({ categories, parentKey: null, key: 'vehicle' })).toBeUndefined();
      },
    });
  });

  it('rejects a second apply', async () => {
    await helpers.applyOnboardingSetup({ answers: SKIPPED, raw: true });

    const response = await helpers.applyOnboardingSetup({ answers: { ...SKIPPED, holdings: ['bank'] } });

    expect(response.statusCode).toBe(ERROR_CODES.ConflictError);
    expect(
      findCategory({ categories: await helpers.getCategoriesList(), parentKey: null, key: 'vehicle' }),
    ).toBeDefined();
  });

  it('rejects an unknown answer', async () => {
    const response = await helpers.applyOnboardingSetup({
      answers: { ...SKIPPED, goals: ['retire'] } as unknown as SetupAnswers,
    });

    expect(response.statusCode).toBe(ERROR_CODES.ValidationError);
  });
});

describe('Onboarding setup catalog', () => {
  it('lists the seeded main categories, Business and every tag set', async () => {
    const catalog = await helpers.getOnboardingSetupCatalog({ raw: true });

    const categoryKeys = catalog.categories.map((c) => c.key);
    expect(categoryKeys).toEqual(expect.arrayContaining(['food', 'vehicle', 'income', 'other', 'business']));
    expect(catalog.categories.find((c) => c.key === 'business')).toEqual({
      key: 'business',
      name: 'Business',
      color: expect.any(String),
    });

    expect(catalog.tagSets.priority.map((t) => t.name)).toEqual(['Want', 'Need', 'Must']);
    expect(catalog.tagSets.travel.map((t) => t.key)).toEqual(['travel', 'project']);
    expect(catalog.tagSets.business.map((t) => t.key)).toEqual(['business', 'tax-deductible', 'reimbursable']);

    const colors = Object.values(catalog.tagSets).flatMap((set) => set.map((t) => t.color));
    expect(new Set(colors).size).toBe(colors.length);
  });

  it('writes nothing', async () => {
    const categoriesBefore = await helpers.getCategoriesList();
    const tagsBefore = await helpers.getTags({ raw: true });

    await helpers.getOnboardingSetupCatalog({ raw: true });

    expect(await helpers.getCategoriesList()).toHaveLength(categoriesBefore.length);
    expect(await helpers.getTags({ raw: true })).toHaveLength(tagsBefore.length);
    expect((await helpers.getOnboarding({ raw: true })).setup).toBeUndefined();
  });

  it('translates names to the request locale', async () => {
    const en = await helpers.getOnboardingSetupCatalog({ raw: true });
    const uk = await helpers.getOnboardingSetupCatalog({ raw: true, headers: { 'Accept-Language': 'uk' } });

    expect(uk.tagSets.priority.map((t) => t.key)).toEqual(en.tagSets.priority.map((t) => t.key));
    expect(uk.tagSets.priority.map((t) => t.name)).not.toEqual(en.tagSets.priority.map((t) => t.name));
    expect(uk.categories.find((c) => c.key === 'food')?.name).not.toBe(
      en.categories.find((c) => c.key === 'food')?.name,
    );
  });
});
