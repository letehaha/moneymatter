import { requestContext } from '@common/request-context';
import { createController } from '@controllers/helpers/controller-factory';
import { ZodOnboardingStateUpdateSchema, ZodSetupAnswersSchema } from '@models/user-settings.model';
import { applySetupAnswers } from '@services/onboarding-setup/apply-setup-answers.service';
import { getSetupCatalog } from '@services/onboarding-setup/get-setup-catalog.service';
import * as onboardingService from '@services/user-settings/onboarding';
import { z } from 'zod';

/**
 * GET /user/settings/onboarding
 * Returns the user's onboarding state merged with auto-detected completed tasks
 */
export const getOnboarding = createController(z.object({}), async ({ user }) => {
  const { id: userId } = user;

  // Get stored onboarding state and auto-detect completed tasks in parallel
  const [storedState, detectedTasks] = await Promise.all([
    onboardingService.getOnboardingState({ userId }),
    onboardingService.detectCompletedTasks({ userId }),
  ]);

  // Merge stored completed tasks with detected ones (remove duplicates)
  const allCompletedTasks = [...new Set([...storedState.completedTasks, ...detectedTasks])];

  return {
    data: {
      ...storedState,
      completedTasks: allCompletedTasks,
    },
  };
});

/**
 * PUT /user/settings/onboarding
 * Updates the user's onboarding state
 */
export const updateOnboarding = createController(
  z.object({
    body: ZodOnboardingStateUpdateSchema,
  }),
  async ({ user, body }) => {
    const { id: userId } = user;
    const data = await onboardingService.updateOnboardingState({
      userId,
      onboardingState: body,
    });

    return { data };
  },
);

/**
 * POST /user/settings/onboarding/setup
 * Applies the setup answers; runs once per user.
 */
export const applyOnboardingSetup = createController(
  z.object({ body: z.object({ answers: ZodSetupAnswersSchema }) }),
  async ({ user, body }) => {
    const data = await applySetupAnswers({ userId: user.id, answers: body.answers });

    return { data };
  },
);

/**
 * GET /user/settings/onboarding/setup/catalog
 * Translated categories and tag sets the setup can add, for the onboarding preview.
 */
export const getOnboardingSetupCatalog = createController(z.object({}), async () => ({
  data: getSetupCatalog({ locale: requestContext.getLocale() }),
}));
