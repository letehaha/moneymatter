/**
 * Synci Data API types, shaped by live responses: ids, `live` and `booked` arrive as JSON
 * numbers/booleans although the OpenAPI spec types them as strings.
 */
import type { AuthTrackingMetadata } from '../types';

export interface SynciCredentials {
  apiKey: string;
}

export interface SynciMetadata extends AuthTrackingMetadata {
  accountCount?: number;
  consentValidUntil?: string;
  /** Connected through MoneyMatter's own Synci app instead of the user's Synci account. */
  managed?: true;
  /** Connected on a trial, and the user has not had the plan since. */
  managedTrial?: true;
  /** When the plan or trial behind a managed connection ended. */
  managedLapsedAt?: string;
}

export interface SynciPage<T> {
  data: T[];
  meta?: { current_page: number; last_page: number; total: number };
}

export interface SynciApiBalance {
  cleared?: number | null;
  available?: number | null;
  currency?: string | null;
}

export interface SynciApiAccount {
  id: number | string;
  financial_connection_id: number | string;
  currency: string | null;
  name: string | null;
  display_name: string | null;
  custom_name: string | null;
  iban: string | null;
  mask: string | null;
  live: boolean;
  /** Set while Synci still loads older history, one window of up to 90 days at a time. */
  transactions_backfill_cursor?: string | null;
  transactions_last_synced_at?: string | null;
  account_category: string | null;
  cash_account_type: string | null;
  product_name?: string | null;
  balance?: SynciApiBalance | null;
}

export interface SynciApiConnection {
  id: number | string;
  status: string | null;
  consent_expires_at: string | null;
  /** Null while consent is pending or the user abandoned it. */
  activated_at?: string | null;
  institution?: { name?: string | null; logo?: string | null } | null;
}

export interface SynciApiTransaction {
  id: number | string;
  financial_account_id: number | string;
  amount: string;
  currency: string;
  booked: boolean;
  origin: string;
  booking_date: string;
  booking_datetime?: string | null;
  value_date?: string | null;
  mapped_fields?: { date?: string | null; payee?: string | null; description?: string | null } | null;
  creditor?: { name?: string | null } | null;
  debtor?: { name?: string | null } | null;
  remittance_information?: { unstructured?: string | null; structured?: string | null } | null;
  external_identifiers?: {
    integrator_transaction_id?: string | null;
    institution_transaction_id?: string | null;
  } | null;
  currency_exchange?: Record<string, unknown> | null;
  codes?: { bank_transaction_code?: string | null } | null;
}
