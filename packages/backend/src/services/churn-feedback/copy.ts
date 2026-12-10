import { SUPPORTED_LOCALES } from '@bt/shared/i18n/locales';
import type { FeedbackEmailType } from '@models/user-feedback-emails.model';

type CopyLocale = typeof SUPPORTED_LOCALES.ENGLISH | typeof SUPPORTED_LOCALES.UKRAINIAN;

/**
 * Plain text, written by hand. The service refuses to send while a subject or body is empty.
 * Every body must end by saying this is the only such email: there is no unsubscribe link.
 */
export const FEEDBACK_EMAIL_COPY: Record<FeedbackEmailType, Record<CopyLocale, { subject: string; body: string }>> = {
  went_quiet: {
    en: {
      subject: 'Quick question about MoneyMatter',
      body: [
        'Hi,',
        "I'm Dmytro, I build MoneyMatter. You used it for a while and then stopped, and I'd really like to know why.",
        'Was something missing, something broken, did you find another app, you moved to self-host, or did life just get busy? Any answer helps.',
        'Just hit reply. Even a few words would be valuable feedback.',
        "This is the only email like this you'll get from me.",
        'Dmytro',
      ].join('\n\n'),
    },
    uk: {
      subject: 'Коротке питання про MoneyMatter',
      body: [
        'Привіт!',
        'Я Дмитро, розробляю MoneyMatter. Ви якийсь час користувалися застосунком, а потім перестали, і мені дуже хочеться зрозуміти чому.',
        'Вам чогось бракувало, щось не працювало, знайшли інший застосунок чи просто стало не до того? Будь-яка відповідь допоможе.',
        'Просто дайте відповідь на цей лист. Навіть кілька слів будуть цінним відгуком.',
        'Це єдиний такий лист, який ви від мене отримаєте.',
        'Дмитро',
      ].join('\n\n'),
    },
  },
  trial_ended: {
    en: {
      subject: 'Quick question about your MoneyMatter trial',
      body: [
        'Hi,',
        "I'm Dmytro, I build MoneyMatter. Your trial has ended and you didn't pick a plan, which is completely fine.",
        "I'd like to understand what held you back. Was it the price, a missing feature, something that didn't work, or something else?",
        'Just hit reply. Even a few words would be valuable feedback.',
        "This is the only email like this you'll get from me.",
        'Dmytro',
      ].join('\n\n'),
    },
    uk: {
      subject: 'Коротке питання про пробний період MoneyMatter',
      body: [
        'Привіт!',
        'Я Дмитро, розробляю MoneyMatter. Ваш пробний період закінчився, а тариф ви не обрали, і це цілком нормально.',
        'Хочу зрозуміти, що вас зупинило. Ціна, бракувало якоїсь функції, щось не працювало чи щось інше?',
        'Просто дайте відповідь на цей лист. Навіть кілька слів буде цінним відгуком.',
        'Це єдиний такий лист, який ви від мене отримаєте.',
        'Дмитро',
      ].join('\n\n'),
    },
  },
};

export const getFeedbackEmailCopy = ({ type, locale }: { type: FeedbackEmailType; locale: string }) =>
  FEEDBACK_EMAIL_COPY[type][
    locale === SUPPORTED_LOCALES.UKRAINIAN ? SUPPORTED_LOCALES.UKRAINIAN : SUPPORTED_LOCALES.ENGLISH
  ];
