/** Brand names and amounts the tour illustrations show; categories resolve from the user's own seeded ones by key. */

export interface SampleBrand {
  name: string;
  domain: string | null;
}

export interface SampleRecord extends SampleBrand {
  categoryKey: string;
  amount: number;
  tag?: keyof typeof SAMPLE_TAGS;
}

/** The need/want/must starter tags, with their seeded colors. */
export const SAMPLE_TAGS = {
  need: { nameKey: 'featureTour.samples.tags.need', color: '#c35a04' },
  want: { nameKey: 'featureTour.samples.tags.want', color: '#16a34a' },
  must: { nameKey: 'featureTour.samples.tags.must', color: '#dc2626' },
};

export const SAMPLE_RECORDS: SampleRecord[] = [
  { name: 'Lidl', domain: 'lidl.com', categoryKey: 'groceries', amount: -54.2, tag: 'need' },
  { name: 'Shell', domain: 'shell.com', categoryKey: 'fuel', amount: -62, tag: 'must' },
  { name: 'Uber', domain: 'uber.com', categoryKey: 'taxi', amount: -18.5, tag: 'want' },
  { name: 'Starbucks', domain: 'starbucks.com', categoryKey: 'bar-cafe', amount: -6.4, tag: 'want' },
  { name: 'IKEA', domain: 'ikea.com', categoryKey: 'home-garden', amount: -129, tag: 'need' },
  { name: 'Acme Inc.', domain: null, categoryKey: 'wage-invoices', amount: 3200 },
];

export const SAMPLE_BANKS: (SampleBrand & { balance: number })[] = [
  { name: 'Revolut', domain: 'revolut.com', balance: 2480 },
  { name: 'Wise', domain: 'wise.com', balance: 1325.4 },
  { name: 'Chase', domain: 'chase.com', balance: 6210 },
];

export type SampleSource = SampleBrand & { iconSrc?: string; iconify?: string; isBank?: boolean };

/** `iconSrc` is the asset the import page ships; logo.dev's YNAB mark is too pale on the light tile. */
export const SAMPLE_IMPORT_SOURCES: SampleSource[] = [
  { name: 'Excel · CSV', domain: null, iconify: 'vscode-icons:file-type-excel' },
  { name: 'YNAB', domain: null, iconSrc: '/img/logos/ynab.webp' },
  { name: 'Wallet', domain: null, iconSrc: '/img/logos/budgetbakers.webp' },
  { name: 'OFX', domain: null },
];

export const SAMPLE_SUBSCRIPTIONS: (SampleBrand & { amount: number })[] = [
  { name: 'Netflix', domain: 'netflix.com', amount: 15.99 },
  { name: 'Spotify', domain: 'spotify.com', amount: 10.99 },
  { name: 'iCloud+', domain: 'apple.com', amount: 2.99 },
  { name: 'ChatGPT Plus', domain: 'openai.com', amount: 20 },
];

export const SAMPLE_HOLDINGS: (SampleBrand & { ticker: string; value: number; change: number })[] = [
  { name: 'Vanguard S&P 500', ticker: 'VOO', domain: 'vanguard.com', value: 9640, change: 0.124 },
  { name: 'Apple', ticker: 'AAPL', domain: 'apple.com', value: 4820, change: 0.082 },
  { name: 'Bitcoin', ticker: 'BTC', domain: 'bitcoin.org', value: 3990, change: -0.031 },
];

export const SAMPLE_BUDGETS = [
  { categoryKey: 'groceries', spent: 320, limit: 400 },
  { categoryKey: 'restaurant', spent: 141, limit: 150 },
  { categoryKey: 'free-time', spent: 60, limit: 120 },
  { categoryKey: 'taxi', spent: 38, limit: 80 },
];

export const SAMPLE_SPENDING = [
  { categoryKey: 'housing', share: 0.38 },
  { categoryKey: 'food', share: 0.27 },
  { categoryKey: 'transportation', share: 0.21 },
  { categoryKey: 'life', share: 0.14 },
];

export const SAMPLE_GOALS = [
  { nameKey: 'featureTour.samples.goals.trip', saved: 4800, target: 6000, tone: 'green' },
  { nameKey: 'featureTour.samples.goals.emergencyFund', saved: 6200, target: 10000, tone: 'blue' },
  { nameKey: 'featureTour.samples.goals.laptop', saved: 900, target: 2500, tone: 'purple' },
] as const;

export const SAMPLE_MORTGAGE = { nameKey: 'featureTour.samples.loans.mortgage', left: 184000, rate: 0.039, paid: 0.28 };

export const SAMPLE_LOANS = [
  SAMPLE_MORTGAGE,
  { nameKey: 'featureTour.samples.loans.carLoan', left: 12600, rate: 0.064, paid: 0.42 },
];

export const SAMPLE_NET_WORTH = { total: 99400, change: 0.06, apartment: 240000, car: 31000, startup: 15000 };

export const SAMPLE_FIRE = { saved: 196000, target: 850000, yearsLeft: 14 };

export const SAMPLE_INVESTMENTS_CHANGE = 0.094;

export const SAMPLE_TRANSFER_AMOUNT = 500;
