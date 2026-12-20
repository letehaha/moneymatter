import type {
  InvestmentImportEstimateCostRequest,
  InvestmentImportExecuteRequest,
  InvestmentImportExecuteResponse,
  InvestmentImportExtractRequest,
  InvestmentImportExtractionResult,
  StatementCostEstimate,
} from '@bt/shared/types';
import type Securities from '@models/investments/securities.model';

import { type UtilizeReturnType, makeRequest } from '../common';

/** One import holding for a security that is already in the DB. */
export const buildImportHolding = ({
  portfolioId,
  security,
  transactions,
}: {
  portfolioId: string;
  security: Securities;
  transactions: { date: string; side: 'buy' | 'sell'; quantity: string; price: string }[];
}): InvestmentImportExecuteRequest['holdings'][number] => ({
  tempId: `holding-${security.symbol}`,
  parsedSymbol: security.symbol!,
  parsedName: security.name,
  resolvedSecurity: {
    securityId: security.id,
    providerSymbol: security.providerSymbol,
    symbol: security.symbol!,
    name: security.name!,
    assetClass: security.assetClass,
    providerName: security.providerName,
    currencyCode: security.currencyCode,
    exchangeName: security.exchangeName ?? undefined,
    cryptoCurrencyCode: security.cryptoCurrencyCode ?? undefined,
    alreadyInDb: true,
  },
  resolvedConfidence: 'auto',
  portfolioId,
  currencyCode: security.currencyCode,
  hasExistingHolding: false,
  transactions: transactions.map((tx, index) => ({
    ...tx,
    tempId: `tx-${security.symbol}-${index}`,
    fees: '0',
    amount: (Number(tx.quantity) * Number(tx.price)).toFixed(10),
    possibleDuplicateOf: null,
  })),
});

export function investmentImportEstimateCost<R extends boolean | undefined = false>({
  payload,
  raw,
}: {
  payload: InvestmentImportEstimateCostRequest;
  raw?: R;
}): UtilizeReturnType<() => StatementCostEstimate, R> {
  return makeRequest<StatementCostEstimate, R>({
    method: 'post',
    url: '/investments/transactions-import/estimate-cost',
    payload,
    raw,
  });
}

export function investmentImportExtract<R extends boolean | undefined = false>({
  payload,
  raw,
}: {
  payload: InvestmentImportExtractRequest;
  raw?: R;
}): UtilizeReturnType<() => InvestmentImportExtractionResult, R> {
  return makeRequest<InvestmentImportExtractionResult, R>({
    method: 'post',
    url: '/investments/transactions-import/extract',
    payload,
    raw,
  });
}

export function investmentImportExecute<R extends boolean | undefined = false>({
  payload,
  raw,
}: {
  payload: InvestmentImportExecuteRequest;
  raw?: R;
}): UtilizeReturnType<() => InvestmentImportExecuteResponse, R> {
  return makeRequest<InvestmentImportExecuteResponse, R>({
    method: 'post',
    url: '/investments/transactions-import/execute',
    payload,
    raw,
  });
}
