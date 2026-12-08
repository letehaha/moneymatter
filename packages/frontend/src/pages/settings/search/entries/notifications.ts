import type { SettingsSearchEntry } from '../types';

export const NOTIFICATION_ENTRIES: SettingsSearchEntry[] = [
  {
    id: 'notifications-watchlistAlerts',
    page: 'notifications',
    labelKey: 'settings.notifications.categories.watchlistAlerts.label',
    descriptionKey: 'settings.notifications.categories.watchlistAlerts.description',
  },
  {
    id: 'unrealized-loss-alert',
    page: 'notifications',
    labelKey: 'settings.general.unrealizedLossAlert.label',
    descriptionKey: 'settings.general.unrealizedLossAlert.description',
  },
  {
    id: 'notifications-subscriptionReminders',
    page: 'notifications',
    labelKey: 'settings.notifications.categories.subscriptionReminders.label',
    descriptionKey: 'settings.notifications.categories.subscriptionReminders.description',
  },
  {
    id: 'notifications-invitations',
    page: 'notifications',
    labelKey: 'settings.notifications.categories.invitations.label',
    descriptionKey: 'settings.notifications.categories.invitations.description',
  },
  {
    id: 'notifications-appUpdates',
    page: 'notifications',
    labelKey: 'settings.notifications.categories.appUpdates.label',
    descriptionKey: 'settings.notifications.categories.appUpdates.description',
  },
];
