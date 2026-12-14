import { NOTIFICATION_TYPES, type NotificationType } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';

import { renderPushBody } from './render-push-body';

type RenderInput = Parameters<typeof renderPushBody>[0]['notification'];

const notification = ({
  type,
  message = null,
  payload = {},
}: {
  type: NotificationType;
  message?: string | null;
  payload?: Record<string, unknown>;
}): RenderInput => ({ type, message, payload });

const RECEIVED_TYPES: NotificationType[] = [
  NOTIFICATION_TYPES.shareInvitationReceived,
  NOTIFICATION_TYPES.householdInvitationReceived,
];

describe('renderPushBody', () => {
  it('renders a received invitation as @owner · resource, leaving out a missing part', () => {
    for (const type of RECEIVED_TYPES) {
      const render = (payload: Record<string, unknown>) =>
        renderPushBody({ notification: notification({ type, message: 'stored message', payload }) });

      expect(render({ owner: { id: 1, username: 'alice', avatar: null }, resourceName: 'Main account' })).toBe(
        '@alice · Main account',
      );
      expect(render({ resourceName: 'Main account' })).toBe('Main account');
      expect(render({ owner: { id: 1, username: 'alice', avatar: null } })).toBe('@alice');
      expect(render({})).toBeNull();
    }
  });

  it('is the stored message for every other type, and no body for a null or empty one', () => {
    expect(
      renderPushBody({
        notification: notification({
          type: NOTIFICATION_TYPES.subscriptionReminder,
          message: '"Apple Music" is due on 2026-10-20',
        }),
      }),
    ).toBe('"Apple Music" is due on 2026-10-20');
    expect(
      renderPushBody({ notification: notification({ type: NOTIFICATION_TYPES.watchlistAlert, message: null }) }),
    ).toBeNull();
    expect(
      renderPushBody({ notification: notification({ type: NOTIFICATION_TYPES.unrealizedLossAlert, message: '' }) }),
    ).toBeNull();
  });
});
