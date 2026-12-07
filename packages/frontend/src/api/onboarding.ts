import { api } from '@/api/_api';
import type { SetupAnswers, SetupCatalog } from '@bt/shared/types';

interface OnboardingState {
  completedTasks: string[];
  isDismissed: boolean;
  dismissedAt: string | null;
  setup?: { answers: SetupAnswers; completedAt: string };
  featureTourClosedAt?: string;
}

export const getOnboardingState = async (): Promise<OnboardingState> => {
  const result = await api.get('/user/settings/onboarding');
  return result;
};

export const updateOnboardingState = async ({
  state,
}: {
  state: Partial<OnboardingState>;
}): Promise<OnboardingState> => {
  const result = await api.put('/user/settings/onboarding', state);
  return result;
};

export const applyOnboardingSetup = async ({ answers }: { answers: SetupAnswers }): Promise<OnboardingState['setup']> =>
  api.post('/user/settings/onboarding/setup', { answers });

export const getOnboardingSetupCatalog = async (): Promise<SetupCatalog> =>
  api.get('/user/settings/onboarding/setup/catalog');
