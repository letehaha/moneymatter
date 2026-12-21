import {
  RESOURCE_TYPES,
  SHARE_PERMISSIONS,
  TRANSACTION_TYPES,
  TRANSFER_TARGET_KINDS,
  type TransactionTransferTarget,
} from '@bt/shared/types';
import { VENTURE_CASH_FLOW_MODE, VENTURE_EVENT_TYPE } from '@bt/shared/types/venture';
import { describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';

type ListedRow = { id: string; transferTarget?: TransactionTransferTarget | null };

const NO_LOGO = { logoDomain: null, logoInitials: null, logoColor: null, logoIcon: null, logoImageId: null };

describe('GET /transactions with includeTransferTarget', () => {
  it('names the portfolio or deal of each transfer row, for its owner only', async () => {
    const account = await helpers.createAccountIn({ currencyCode: global.BASE_CURRENCY.code });
    const portfolio = await helpers.createPortfolio({
      payload: helpers.buildPortfolioPayload({ name: 'Retirement' }),
      raw: true,
    });
    const deposit = await helpers.accountToPortfolioTransfer({
      portfolioId: portfolio.id,
      payload: { accountId: account.id, amount: '100', date: '2030-01-10' },
      raw: true,
    });
    const withdrawal = await helpers.portfolioToAccountTransfer({
      portfolioId: portfolio.id,
      payload: { accountId: account.id, amount: '40', currencyCode: global.BASE_CURRENCY.code, date: '2030-01-12' },
      raw: true,
    });

    const deal = await helpers.createVentureDeal({
      payload: helpers.buildVentureDealPayload({ name: 'SK 116', currencyCode: global.BASE_CURRENCY.code }),
      raw: true,
    });
    const [ventureTx] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: account.id,
        amount: 500,
        transactionType: TRANSACTION_TYPES.expense,
      }),
      raw: true,
    });
    await helpers.createVentureEvent({
      dealId: deal.id,
      payload: {
        type: VENTURE_EVENT_TYPE.initial_investment,
        eventDate: '2030-01-15',
        cashFlowMode: VENTURE_CASH_FLOW_MODE.linked,
        transactionIds: [ventureTx!.id],
      },
      raw: true,
    });
    const [plainTx] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({ accountId: account.id, amount: 20 }),
      raw: true,
    });

    const withoutFlag = await helpers.getTransactions({ raw: true });
    expect(withoutFlag.some((tx) => 'transferTarget' in tx)).toBe(false);

    const rows: ListedRow[] = await helpers.getTransactions({ includeTransferTarget: true, raw: true });
    const targetOf = ({ id }: { id: string }) => rows.find((tx) => tx.id === id)?.transferTarget;
    const portfolioTarget = {
      kind: TRANSFER_TARGET_KINDS.portfolio,
      id: portfolio.id,
      name: 'Retirement',
      isDeleted: false,
      ...NO_LOGO,
    };
    expect(targetOf({ id: deposit.transactionId! })).toEqual(portfolioTarget);
    expect(targetOf({ id: withdrawal.transactionId! })).toEqual(portfolioTarget);
    expect(targetOf({ id: ventureTx!.id })).toEqual({
      kind: TRANSFER_TARGET_KINDS.venture,
      id: deal.id,
      name: 'SK 116',
      isDeleted: false,
      ...NO_LOGO,
    });
    expect(targetOf({ id: plainTx!.id })).toBeNull();

    const recipient = await helpers.provisionSecondUserWithBaseCurrency();
    const invitation = await helpers.createShareInvitation({
      inviteeEmail: recipient.email,
      resourceType: RESOURCE_TYPES.account,
      resourceId: account.id,
      permission: SHARE_PERMISSIONS.read,
      raw: true,
    });
    const recipientRows: ListedRow[] = await helpers.asUser({
      cookies: recipient.cookies,
      fn: async () => {
        await helpers.acceptShareInvitation({ token: invitation.token });
        return helpers.getTransactions({ includeTransferTarget: true, raw: true });
      },
    });
    const recipientDeposit = recipientRows.find((tx) => tx.id === deposit.transactionId);
    expect(recipientDeposit).toBeDefined();
    expect(recipientDeposit!.transferTarget).toBeNull();
    expect(recipientRows.find((tx) => tx.id === ventureTx!.id)!.transferTarget).toBeNull();

    await helpers.deletePortfolio({ portfolioId: portfolio.id, raw: true });
    await helpers.deleteVentureDeal({ dealId: deal.id, raw: true });
    const afterDelete: ListedRow[] = await helpers.getTransactions({ includeTransferTarget: true, raw: true });
    const deletedTargetOf = ({ id }: { id: string }) => afterDelete.find((tx) => tx.id === id)?.transferTarget;
    expect(deletedTargetOf({ id: deposit.transactionId! })).toEqual({ ...portfolioTarget, isDeleted: true });
    expect(deletedTargetOf({ id: withdrawal.transactionId! })).toEqual({ ...portfolioTarget, isDeleted: true });
    // Deleting a deal unlinks its transactions, so they lose the target.
    expect(deletedTargetOf({ id: ventureTx!.id })).toBeNull();
  });
});
