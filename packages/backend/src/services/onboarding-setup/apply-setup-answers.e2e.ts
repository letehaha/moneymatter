import type { CategoryModel, SetupAnswers } from '@bt/shared/types';
import { beforeEach, describe, expect, it } from '@jest/globals';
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

const tagIdsByName = async ({ names }: { names: string[] }) =>
  (await helpers.getTags({ raw: true })).filter((tag) => names.includes(tag.name)).map((tag) => tag.id);

const tagAnalysisWidgets = async () =>
  (await helpers.getUserSettings({ raw: true })).dashboard?.widgets.filter((w) => w.widgetId === 'tag-analysis');

describe('Apply onboarding setup answers', () => {
  // Apply runs only before the base currency is picked, so every case starts as a fresh signup.
  beforeEach(async () => {
    global.APP_AUTH_COOKIES = (await helpers.signUpSecondUser()).cookies;
  });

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
    expect(findCategory({ categories, parentKey: null, key: 'food' })).toBeDefined();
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

    const expectedTagIds = await tagIdsByName({
      names: ['Travel', 'Project', 'Business', 'Tax-deductible', 'Reimbursable'],
    });
    expect(expectedTagIds).toHaveLength(5);
    const [tagAnalysis] = (await tagAnalysisWidgets())!;
    expect((tagAnalysis!.config!.tagIds as string[]).toSorted()).toEqual(expectedTagIds.toSorted());

    expect((await helpers.getOnboarding({ raw: true })).setup).toEqual(result);
  });

  it('adds a separate tag analysis for need/want/must when it is picked with another set', async () => {
    await helpers.applyOnboardingSetup({ answers: { ...SKIPPED, tagSets: ['priority', 'travel'] }, raw: true });

    const widgets = (await tagAnalysisWidgets())!;
    expect(widgets.map((widget) => widget.id)).toEqual(['tag-analysis', 'tag-analysis-2']);

    const priorityTagIds = await tagIdsByName({ names: ['Want', 'Need', 'Must'] });
    expect(priorityTagIds).toHaveLength(3);
    expect((widgets[0]!.config!.tagIds as string[]).toSorted()).toEqual(priorityTagIds.toSorted());

    const travelTagIds = await tagIdsByName({ names: ['Travel', 'Project'] });
    expect((widgets[1]!.config!.tagIds as string[]).toSorted()).toEqual(travelTagIds.toSorted());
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

  it('rejects a repeated answer', async () => {
    const response = await helpers.applyOnboardingSetup({ answers: { ...SKIPPED, tagSets: ['travel', 'travel'] } });

    expect(response.statusCode).toBe(ERROR_CODES.ValidationError);
    expect((await helpers.getOnboarding({ raw: true })).setup).toBeUndefined();
  });

  it('rejects a user who already picked a base currency, and changes nothing', async () => {
    await helpers.setBaseCurrencyForActiveUser({ currencyCode: 'USD' });
    const categoriesBefore = await helpers.getCategoriesList();
    const tagsBefore = await helpers.getTags({ raw: true });
    const settingsBefore = await helpers.getUserSettings({ raw: true });

    const response = await helpers.applyOnboardingSetup({
      answers: { goals: ['track'], holdings: ['bank', 'business'], tagSets: ['travel'] },
    });

    expect(response.statusCode).toBe(ERROR_CODES.ConflictError);
    expect(await helpers.getCategoriesList()).toEqual(categoriesBefore);
    expect(await helpers.getTags({ raw: true })).toEqual(tagsBefore);
    expect(await helpers.getUserSettings({ raw: true })).toEqual(settingsBefore);
    expect((await helpers.getOnboarding({ raw: true })).setup).toBeUndefined();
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
