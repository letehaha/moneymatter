import type {
  SynciApiAccount,
  SynciApiConnection,
  SynciApiTransaction,
} from '@services/bank-data-providers/synci/types';
import { format, subDays } from 'date-fns';
import { HttpResponse, http } from 'msw';

export const VALID_SYNCI_TOKEN = 'valid-synci-token-12345';
export const INVALID_SYNCI_TOKEN = 'invalid-synci-token';

export const SYNCI_BASE_URL = 'https://api.synci.io/api/v1';

export const SYNCI_CHECKING_ID = 997265542160240;
export const SYNCI_CARD_ID = 997265542032257;
export const SYNCI_DISABLED_ID = 997265541703808;
export const SYNCI_INVESTMENT_ID = 997265541895781;
export const SYNCI_NO_CURRENCY_ID = 997265541895782;
export const SYNCI_CONNECTION_ID = 997265492755109;

const account = (overrides: Partial<SynciApiAccount> & Pick<SynciApiAccount, 'id'>): SynciApiAccount => ({
  financial_connection_id: SYNCI_CONNECTION_ID,
  currency: 'EUR',
  name: 'Business Account',
  display_name: 'Business Account',
  custom_name: null,
  iban: 'NL59DEMO4442567186',
  mask: '7186',
  live: true,
  account_category: 'BANK',
  cash_account_type: 'CACC',
  product_name: 'Demo Business Current Account',
  balance: { cleared: 7628.99, available: 7628.99, currency: 'EUR' },
  ...overrides,
});

export const getMockedSynciAccounts = (): SynciApiAccount[] => [
  account({ id: SYNCI_CHECKING_ID }),
  account({
    id: SYNCI_CARD_ID,
    name: 'Credit Card',
    display_name: 'Credit Card',
    iban: null,
    mask: '4064',
    cash_account_type: 'CARD',
    product_name: 'Demo Rewards Card',
    balance: { cleared: -1112.25, available: 1887.75, currency: 'EUR' },
  }),
  account({ id: SYNCI_DISABLED_ID, name: 'Everyday Account', display_name: 'Everyday Account', live: false }),
  account({ id: SYNCI_INVESTMENT_ID, name: 'Brokerage', display_name: 'Brokerage', account_category: 'INVESTMENT' }),
  account({
    id: SYNCI_NO_CURRENCY_ID,
    name: 'Savings',
    display_name: 'Savings',
    currency: null,
    balance: { cleared: 10, available: 10, currency: null },
  }),
];

export const getMockedSynciConnections = (): SynciApiConnection[] => [
  {
    id: SYNCI_CONNECTION_ID,
    status: 'CONNECTED',
    consent_expires_at: '2027-03-16T23:23:49.000000Z',
    institution: { name: 'Synci Demo Bank', logo: null },
  },
];

const day = (daysAgo: number) => format(subDays(new Date(), daysAgo), 'yyyy-MM-dd');

export const synciTransaction = ({
  id,
  amount,
  daysAgo,
  payee = null,
  description = null,
  booked = true,
  origin = 'PROVIDER',
  accountId = SYNCI_CHECKING_ID,
  currency = 'EUR',
  dateOnly = false,
}: {
  id: number;
  amount: string;
  daysAgo: number;
  payee?: string | null;
  description?: string | null;
  booked?: boolean;
  origin?: string;
  accountId?: number;
  currency?: string;
  dateOnly?: boolean;
}): SynciApiTransaction => ({
  id,
  financial_account_id: accountId,
  amount,
  currency,
  booked,
  origin,
  booking_date: day(daysAgo),
  booking_datetime: dateOnly ? null : `${day(daysAgo)}T09:21:00.000000Z`,
  value_date: day(daysAgo),
  mapped_fields: { date: day(daysAgo), payee, description },
  creditor: payee ? { name: payee } : null,
  debtor: null,
  remittance_information: { unstructured: description ?? `REMITTANCE ${id}` },
  external_identifiers: { integrator_transaction_id: `dm_${id}` },
  currency_exchange: null,
});

export const getMockedSynciTransactions = (): SynciApiTransaction[] => [
  synciTransaction({
    id: 997265630253276,
    amount: '-491.80',
    daysAgo: 1,
    payee: 'KLM Royal Dutch Airlines',
    description: 'KLM ROYAL DUTCH AIRLINES',
  }),
  synciTransaction({
    id: 997265630253275,
    amount: '-295.79',
    daysAgo: 1,
    payee: 'KLM Royal Dutch Airlines',
    description: 'KLM ROYAL DUTCH AIRLINES',
  }),
  synciTransaction({ id: 997265630253274, amount: '1500.00', daysAgo: 2, payee: 'Acme BV', description: 'INVOICE 42' }),
  synciTransaction({ id: 997265630253273, amount: '-61.90', daysAgo: 3 }),
  synciTransaction({ id: 997265630253299, amount: '-12.00', daysAgo: 0, payee: 'Pending Cafe', booked: false }),
  synciTransaction({ id: 997265630253298, amount: '250.00', daysAgo: 2, origin: 'ADJUSTMENT' }),
  synciTransaction({ id: 997265630253297, amount: '-40.00', daysAgo: 2, currency: 'USD' }),
];

const isAuthed = (request: Request) => request.headers.get('authorization') === `Bearer ${VALID_SYNCI_TOKEN}`;

const unauthorized = () => HttpResponse.json({ message: 'Unauthenticated.' }, { status: 401 });

const paginate = <T>({ request, items }: { request: Request; items: T[] }) => {
  const params = new URL(request.url).searchParams;
  const size = Number(params.get('page[size]') ?? 20);
  const page = Number(params.get('page[number]') ?? 1);
  return HttpResponse.json({
    data: items.slice((page - 1) * size, page * size),
    meta: { current_page: page, last_page: Math.max(1, Math.ceil(items.length / size)), total: items.length },
  });
};

/** Honors the account and `booking_date_after` filters and paging; never filters `booked`. */
export const getSynciTransactionsMock = ({
  transactions = getMockedSynciTransactions(),
  pageSize,
  onRequest,
}: {
  transactions?: SynciApiTransaction[];
  pageSize?: number;
  onRequest?: (params: URLSearchParams) => void;
} = {}) =>
  http.get(`${SYNCI_BASE_URL}/finance/transactions`, ({ request }) => {
    if (!isAuthed(request)) return unauthorized();
    const params = new URL(request.url).searchParams;
    onRequest?.(params);
    const accountId = params.get('filter[financial_account_id]');
    const after = params.get('filter[booking_date_after]');
    const items = transactions.filter(
      (tx) => String(tx.financial_account_id) === accountId && (!after || tx.booking_date >= after),
    );
    if (pageSize) {
      const url = new URL(request.url);
      url.searchParams.set('page[size]', String(pageSize));
      return paginate({ request: new Request(url), items });
    }
    return paginate({ request, items });
  });

export const getSynciAccountsMock = ({ accounts }: { accounts: SynciApiAccount[] }) => [
  http.get(`${SYNCI_BASE_URL}/finance/accounts`, ({ request }) => {
    if (!isAuthed(request)) return unauthorized();
    return paginate({ request, items: accounts });
  }),

  http.get(`${SYNCI_BASE_URL}/finance/accounts/:accountId`, ({ request, params }) => {
    if (!isAuthed(request)) return unauthorized();
    const found = accounts.find((a) => String(a.id) === params.accountId);
    return found ? HttpResponse.json({ data: found }) : HttpResponse.json({ message: 'Not found' }, { status: 404 });
  }),
];

export const getSynciConnectionsMock = ({ connections }: { connections: SynciApiConnection[] }) =>
  http.get(`${SYNCI_BASE_URL}/finance/connections`, ({ request }) => {
    if (!isAuthed(request)) return unauthorized();
    return paginate({ request, items: connections });
  });

export const synciHandlers = [
  http.get(`${SYNCI_BASE_URL}/user`, ({ request }) => {
    if (!isAuthed(request)) return unauthorized();
    return HttpResponse.json({ data: { id: 997262459109659, name: 'Demo User' } });
  }),

  ...getSynciAccountsMock({ accounts: getMockedSynciAccounts() }),

  getSynciConnectionsMock({ connections: getMockedSynciConnections() }),

  getSynciTransactionsMock(),
];
