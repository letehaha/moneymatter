import { getApiPath } from '@middlewares/entitlements';
import type { Request } from 'express';

type OAuthApiScope = 'finance:read' | 'finance:write';

/**
 * REST routes an OAuth bearer token (Zapier and other third-party apps) may call, keyed by
 * `METHOD /path`. Every other route stays cookie-only. `GET /user` is deliberately absent: it returns
 * billing identifiers and admin flags no third-party app should see; `GET /user/me` serves the identity
 * apps label a connection with.
 */
const OAUTH_API_ROUTES: Record<string, OAuthApiScope> = {
  'GET /user/me': 'finance:read',
  'GET /accounts': 'finance:read',
  'GET /categories': 'finance:read',
  'GET /transactions': 'finance:read',
  'POST /transactions': 'finance:write',
};

/** The scope the route needs, or `undefined` when bearer tokens may not call it. */
export const getOAuthApiRouteScope = ({ req }: { req: Request }): OAuthApiScope | undefined =>
  OAUTH_API_ROUTES[`${req.method} ${getApiPath({ req }).replace(/\/+$/, '')}`];
