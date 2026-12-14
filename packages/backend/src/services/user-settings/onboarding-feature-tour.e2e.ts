import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';

describe('Onboarding feature tour flag', () => {
  it('is unset for a new user', async () => {
    const state = await helpers.getOnboarding({ raw: true });

    expect(state.featureTourClosedAt).toBeUndefined();
  });

  it('stores the close time and keeps the rest of the onboarding state', async () => {
    await helpers.updateOnboarding({ raw: true, onboardingState: { completedTasks: ['create-account'] } });
    const closedAt = new Date().toISOString();

    await helpers.updateOnboarding({ raw: true, onboardingState: { featureTourClosedAt: closedAt } });

    const state = await helpers.getOnboarding({ raw: true });
    expect(state.featureTourClosedAt).toBe(closedAt);
    expect(state.completedTasks).toContain('create-account');
  });

  it('rejects a value that is not a datetime', async () => {
    const response = await helpers.updateOnboarding({
      onboardingState: { featureTourClosedAt: 'yesterday' },
    });

    expect(response.statusCode).toBe(ERROR_CODES.ValidationError);
    expect((await helpers.getOnboarding({ raw: true })).featureTourClosedAt).toBeUndefined();
  });
});
