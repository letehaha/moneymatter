import type { SECURITY_PROVIDER } from './investments/enums';
import type { SecuritySearchResult } from './investments/security.model';
import type { RecordId } from './record-id';
import type { WatchlistItemModel, WatchlistSecurityModel } from './watchlist';

export const TRACKED_SECURITIES_LIMIT = 30;

export interface TrackedSecurityModel extends Pick<
  WatchlistItemModel,
  'lastClose' | 'lastCloseDate' | 'changePercent'
> {
  security: WatchlistSecurityModel & { providerName: SECURITY_PROVIDER; providerSymbol: string };
}

export type TrackSecurityBody = { securityId: RecordId } | { searchResult: SecuritySearchResult };
