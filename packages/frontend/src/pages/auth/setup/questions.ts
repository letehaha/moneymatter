import { SETUP_GOALS, SETUP_HOLDINGS, SETUP_TAG_SETS, type SetupAnswers } from '@bt/shared/types';
import {
  BriefcaseIcon,
  CalendarIcon,
  CarIcon,
  ChartPieIcon,
  CreditCardIcon,
  FlagIcon,
  HouseIcon,
  LandmarkIcon,
  LaptopIcon,
  PercentIcon,
  PlaneIcon,
  RocketIcon,
  TagIcon,
  TrendingDownIcon,
  TrendingUpIcon,
} from '@lucide/vue';
import type { Component } from 'vue';

import type { Tone } from '../components/tones';
import type { PreviewFocus } from './preview/build-preview';

export type QuestionId = keyof SetupAnswers;

export interface SetupQuestion {
  id: QuestionId;
  columns: 1 | 2;
  focus: PreviewFocus;
  options: { value: string; icon: Component; tone: Tone }[];
}

const withVisuals = <T extends string>({
  values,
  visuals,
}: {
  values: readonly T[];
  visuals: Record<T, [Component, Tone]>;
}): SetupQuestion['options'] => values.map((value) => ({ value, icon: visuals[value][0], tone: visuals[value][1] }));

export const SETUP_QUESTIONS: SetupQuestion[] = [
  {
    id: 'goals',
    columns: 2,
    focus: 'dashboard',
    options: withVisuals({
      values: SETUP_GOALS,
      visuals: {
        track: [ChartPieIcon, 'purple'],
        budget: [CalendarIcon, 'orange'],
        save: [FlagIcon, 'green'],
        debt: [TrendingDownIcon, 'red'],
        invest: [TrendingUpIcon, 'blue'],
      },
    }),
  },
  {
    id: 'holdings',
    columns: 2,
    focus: 'sidebar',
    options: withVisuals({
      values: SETUP_HOLDINGS,
      visuals: {
        bank: [LandmarkIcon, 'blue'],
        credit: [CreditCardIcon, 'purple'],
        loans: [PercentIcon, 'red'],
        invest: [TrendingUpIcon, 'green'],
        property: [HouseIcon, 'orange'],
        vehicle: [CarIcon, 'teal'],
        venture: [RocketIcon, 'pink'],
        business: [LaptopIcon, 'yellow'],
      },
    }),
  },
  {
    id: 'tagSets',
    columns: 1,
    focus: 'tags',
    options: withVisuals({
      values: SETUP_TAG_SETS,
      visuals: {
        priority: [TagIcon, 'green'],
        travel: [PlaneIcon, 'blue'],
        business: [BriefcaseIcon, 'orange'],
      },
    }),
  },
];

interface SuggestionRule {
  question: QuestionId;
  value: string;
  when?: (answers: SetupAnswers) => boolean;
  reasonKey: string;
}

const SUGGESTION_RULES: SuggestionRule[] = [
  { question: 'holdings', value: 'bank', reasonKey: 'auth.welcome.reasons.bank' },
  {
    question: 'holdings',
    value: 'loans',
    when: (answers) => answers.goals.includes('debt'),
    reasonKey: 'auth.welcome.reasons.debt',
  },
  {
    question: 'holdings',
    value: 'invest',
    when: (answers) => answers.goals.includes('invest'),
    reasonKey: 'auth.welcome.reasons.invest',
  },
  { question: 'tagSets', value: 'priority', reasonKey: 'auth.welcome.reasons.priority' },
  {
    question: 'tagSets',
    value: 'business',
    when: (answers) => answers.holdings.includes('business'),
    reasonKey: 'auth.welcome.reasons.business',
  },
];

const activeRules = ({ question, answers }: { question: QuestionId; answers: SetupAnswers }) =>
  SUGGESTION_RULES.filter((rule) => rule.question === question && (!rule.when || rule.when(answers)));

/** Ticked when the user first reaches a question; each pick shows why, and can be unticked. */
export const suggestAnswers = ({
  question,
  answers,
}: {
  question: QuestionId;
  answers: SetupAnswers;
}): Partial<SetupAnswers> => {
  const values = activeRules({ question, answers }).map((rule) => rule.value);
  return (values.length ? { [question]: values } : {}) as Partial<SetupAnswers>;
};

/** The i18n key of the reason an option is suggested, if it is. */
export const suggestionReasonKey = ({
  question,
  value,
  answers,
}: {
  question: QuestionId;
  value: string;
  answers: SetupAnswers;
}): string | null => activeRules({ question, answers }).find((rule) => rule.value === value)?.reasonKey ?? null;
