import { API_ERROR_CODES, API_RESPONSE_STATUS } from '@bt/shared/types';
import { getCurrentSessionId } from '@common/lib/cls/session-id';
import { AUTH_COOKIE_PREFIX, auth } from '@config/auth';
import { Unauthorized } from '@js/errors';
import { CacheClient } from '@js/utils/cache';
import { logger } from '@js/utils/logger';
import { captureException, setSentryUser } from '@js/utils/sentry';
import { enforceReadOnly } from '@middlewares/entitlements';
import { getOAuthApiRouteScope } from '@middlewares/oauth-api-routes';
import Users from '@models/users.model';
import { ENTITLEMENT_USER_ATTRIBUTES, type EntitlementUser } from '@services/entitlements/resolve-entitlements.service';
import { McpAuthInfo, verifyMcpToken } from '@services/mcp/auth';
import { recordUserActiveDay } from '@services/user-activity/record-user-active-day';
import { APIError } from 'better-auth';
import { fromNodeHeaders } from 'better-auth/node';
import { NextFunction, Request, Response } from 'express';
import type { WhereOptions } from 'sequelize';

export type AppUser = Pick<Users, 'username' | 'authUserId'> & EntitlementUser;

/** Versioned: entries written with an older `AppUser` shape must not be read after deploy. */
export const APP_USER_CACHE_KEY_PREFIX = 'auth_user:v4:';

const appUserCache = new CacheClient<AppUser>({
  ttl: 60, // 60 seconds
  logPrefix: 'AuthUserCache',
});

export const findAppUser = ({ where }: { where: WhereOptions<Users> }) =>
  Users.findOne({
    where,
    attributes: ['username', 'authUserId', ...ENTITLEMENT_USER_ATTRIBUTES],
    raw: true,
  }) as Promise<AppUser | null>;

/** Remove a user from the cache (e.g., after profile update). Await it: a response that
 *  races the delete can be re-read from the stale entry. */
export function invalidateAppUserCache({ authUserId }: { authUserId: string }): Promise<void> {
  return appUserCache.delete(`${APP_USER_CACHE_KEY_PREFIX}${authUserId}`);
}

const resolveAppUser = async ({ authUserId }: { authUserId: string }): Promise<AppUser | null> => {
  const cacheKey = `${APP_USER_CACHE_KEY_PREFIX}${authUserId}`;
  const cached = await appUserCache.read(cacheKey);
  if (cached) return cached;

  const user = await findAppUser({ where: { authUserId } });
  if (user) await appUserCache.write({ key: cacheKey, value: user });
  return user;
};

const sendAuthError = ({ res, status, message }: { res: Response; status: 401 | 403; message: string }) =>
  res.status(status).json({
    status: API_RESPONSE_STATUS.error,
    response: {
      message,
      code: status === 401 ? API_ERROR_CODES.unauthorized : API_ERROR_CODES.forbidden,
    },
  });

const SESSION_COOKIE_NAMES = [`${AUTH_COOKIE_PREFIX}.session_token`, `__Secure-${AUTH_COOKIE_PREFIX}.session_token`];

const hasSessionCookie = ({ req }: { req: Request }) =>
  (req.headers.cookie ?? '').split(';').some((pair) => SESSION_COOKIE_NAMES.includes(pair.trim().split('=')[0]!));

/** OAuth bearer tokens (Zapier and other third-party apps) reach only the routes in `oauth-api-routes.ts`. */
const authenticateOAuthBearer = async ({ req, res, next }: { req: Request; res: Response; next: NextFunction }) => {
  const scope = getOAuthApiRouteScope({ req });
  if (!scope) return sendAuthError({ res, status: 403, message: 'This endpoint is not available to API tokens' });

  let authInfo: McpAuthInfo;
  try {
    authInfo = await verifyMcpToken({ authorizationHeader: req.headers.authorization });
  } catch (error) {
    if (error instanceof Unauthorized) return sendAuthError({ res, status: 401, message: 'Unauthorized' });
    return next(error);
  }

  if (!authInfo.scopes.includes(scope)) {
    return sendAuthError({ res, status: 403, message: `Missing required scope: ${scope}` });
  }

  try {
    const user = await resolveAppUser({ authUserId: authInfo.extra.authUserId });
    if (!user) return sendAuthError({ res, status: 401, message: 'User not found' });

    req.user = user;
    setSentryUser({ userId: user.id, sessionId: getCurrentSessionId() });
  } catch (error) {
    logger.error({ message: 'OAuth bearer authentication failed', error: error as Error });
    captureException({ error });
    return next(error);
  }

  return enforceReadOnly(req, res, next);
};

/**
 * Middleware to authenticate requests using better-auth sessions.
 *
 * This middleware:
 * 1. Validates the session using better-auth
 * 2. Looks up the app user by authUserId
 * 3. Attaches the user to req.user for downstream handlers
 */
export const authenticateSession = async (req: Request, res: Response, next: NextFunction) => {
  // A session cookie wins: an auth proxy in front of a self-host may inject its own bearer header.
  if (req.headers.authorization?.startsWith('Bearer ') && !hasSessionCookie({ req })) {
    return authenticateOAuthBearer({ req, res, next });
  }

  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });

    if (!session || !session.user) {
      return sendAuthError({ res, status: 401, message: 'Unauthorized' });
    }

    const user = await resolveAppUser({ authUserId: session.user.id });

    if (!user) {
      return sendAuthError({ res, status: 401, message: 'User not found' });
    }

    // Attach user to request for downstream handlers
    req.user = user;
    recordUserActiveDay({ userId: user.id });

    // Set user context for Sentry error tracking (includes sessionId for correlation)
    setSentryUser({
      userId: user.id,
      sessionId: getCurrentSessionId(),
    });
  } catch (error) {
    // `getSession` throws APIError for a rejected credential (malformed or undecryptable
    // cookie, vanished session); everything else is infrastructure (auth store, cache, DB),
    // where a 401 would make the client drop a still-valid session.
    if (error instanceof APIError) {
      return sendAuthError({ res, status: 401, message: 'Unauthorized' });
    }

    logger.error({ message: 'Session authentication failed', error: error as Error });
    captureException({ error });

    return next(error);
  }

  return enforceReadOnly(req, res, next);
};
