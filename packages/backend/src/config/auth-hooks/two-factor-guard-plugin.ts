import { API_ERROR_CODES, FEATURES } from '@bt/shared/types';
import { t } from '@i18n/index';
import { logger } from '@js/utils/logger';
import Users from '@models/users.model';
import { FEATURE_NOT_IN_PLAN_MESSAGE, hasFeature } from '@services/entitlements/feature-trial.service';
import { ENTITLEMENT_USER_ATTRIBUTES, resolveEntitlements } from '@services/entitlements/resolve-entitlements.service';
import { forgetTrustedDevices } from '@services/user/trusted-devices.service';
import { APIError, type BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';

const EMAIL_CODE_PATHS = ['/two-factor/send-otp', '/two-factor/verify-otp'];

const emailCodeSignInOnly = () =>
  new APIError('FORBIDDEN', {
    code: 'EMAIL_CODE_SIGN_IN_ONLY',
    message: t({ key: 'auth.errors.emailCodeSignInOnly' }),
  });

// better-auth answers `/two-factor/send-otp` with success whatever `sendOTP` does, so a failed send is
// recorded on the request's auth context for the after-hook to report.
const failedEmailCodeContexts = new WeakSet<object>();

export const markEmailCodeNotSent = ({ authContext }: { authContext: object }) => {
  failedEmailCodeContexts.add(authContext);
};

/**
 * An emailed code is only a fallback at the sign-in code step. Without these guards a signed-in
 * user could turn two-factor on with email alone: no authenticator and no backup codes.
 */
export const twoFactorGuardPlugin = () =>
  ({
    id: 'two-factor-guard',
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === '/two-factor/enable',
          // Runs ahead of schema validation, so the body is untyped here.
          handler: createAuthMiddleware(async (ctx) => {
            if ((ctx.body as { method?: unknown } | undefined)?.method === 'otp') throw emailCodeSignInOnly();

            // The plan check has to run on the path better-auth resolved: Express matches the raw one,
            // so `/auth/./two-factor/enable` skips a route-level gate.
            const session = await getSessionFromCtx(ctx);
            if (!session) throw new APIError('UNAUTHORIZED');

            const user = await Users.findOne({
              where: { authUserId: session.user.id },
              attributes: [...ENTITLEMENT_USER_ATTRIBUTES],
              raw: true,
            });
            if (!user) throw new APIError('UNAUTHORIZED');
            if (!hasFeature({ entitlements: await resolveEntitlements({ user }), feature: FEATURES.two_factor })) {
              throw new APIError('PAYMENT_REQUIRED', {
                code: API_ERROR_CODES.planRequired,
                message: FEATURE_NOT_IN_PLAN_MESSAGE,
              });
            }
          }),
        },
        {
          matcher: (ctx) => EMAIL_CODE_PATHS.includes(ctx.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            if (await getSessionFromCtx(ctx)) throw emailCodeSignInOnly();
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => ctx.path === '/two-factor/send-otp',
          handler: createAuthMiddleware(async (ctx) => {
            if (!failedEmailCodeContexts.has(ctx.context)) return;
            throw new APIError('SERVICE_UNAVAILABLE', {
              code: 'EMAIL_CODE_NOT_SENT',
              message: t({ key: 'auth.errors.emailCodeNotSent' }),
            });
          }),
        },
        {
          // better-auth forgets only the browser that turns two-factor off; without this the other
          // trusted browsers would skip the code again once two-factor is turned back on.
          matcher: (ctx) => ctx.path === '/two-factor/disable',
          handler: createAuthMiddleware(async (ctx) => {
            // After-hooks also run for a failed request, and a session refresh can set `newSession` on one.
            if (ctx.context.returned instanceof APIError) return;
            const userId = ctx.context.newSession?.user.id;
            if (!userId) return;
            try {
              await forgetTrustedDevices({ authUserId: userId });
            } catch (error) {
              logger.error({ message: 'Failed to forget trusted devices', error: error as Error }, { userId });
            }
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
