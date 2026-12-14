import { API_ERROR_CODES, type RecordId, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { t } from '@i18n/index';
import { describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';

const createLoan = ({ paymentTagIds }: { paymentTagIds?: string[] } = {}) =>
  helpers.createLoan({
    payload: helpers.buildCreateLoanPayload({
      initialBalance: 10_000,
      originalPrincipal: 10_000,
      currencyCode: global.BASE_CURRENCY_CODE,
      paymentTagIds,
    }),
    raw: true,
  });

// Not "Want", "Need" or "Must": every new user already has those, and a duplicate name is refused.
const createTag = (name: string) => helpers.createTag({ payload: { name, color: '#3b82f6' }, raw: true });

const tagsOf = async ({ id }: { id: string }) =>
  ((await helpers.getTransactionById({ id, raw: true }))!.tags ?? []).map((tag) => tag.id).toSorted();

const createTaggedExpense = async ({ accountId, tagIds }: { accountId: string; tagIds?: string[] }) => {
  const [tx] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId: accountId as RecordId,
      amount: 100,
      transactionType: TRANSACTION_TYPES.expense,
      tagIds,
    }),
    raw: true,
  });
  return tx;
};

const payLoanWithTags = async ({
  accountId,
  loanId,
  tagIds,
}: {
  accountId: string;
  loanId: string;
  tagIds: string[];
}) => {
  const [cashLeg] = await helpers.createTransaction({
    payload: { ...helpers.buildLoanPaymentPayload({ accountId, loanId, amount: 100 }), tagIds },
    raw: true,
  });
  return cashLeg;
};

describe('Loan payment tags', () => {
  it('adds the loan tags to every way a transaction becomes a payment, once, and follows loan edits', async () => {
    const [save, want, other] = await Promise.all([createTag('Saving'), createTag('Treat'), createTag('Misc')]);
    const account = await helpers.createAccount({ raw: true });

    const loan = await createLoan({ paymentTagIds: [save.id] });
    const plainLoan = await createLoan();
    expect(loan.loanDetails.paymentTagIds).toEqual([save.id]);
    expect(plainLoan.loanDetails.paymentTagIds).toEqual([]);
    expect((await helpers.getLoanById({ id: loan.id, raw: true })).loanDetails.paymentTagIds).toEqual([save.id]);
    expect(
      (await helpers.getLoans({ raw: true })).map((row) => ({ id: row.id, tags: row.loanDetails.paymentTagIds })),
    ).toEqual(
      expect.arrayContaining([
        { id: loan.id, tags: [save.id] },
        { id: plainLoan.id, tags: [] },
      ]),
    );

    // Recorded payment: no tagIds, an empty list, and its own list all end with the union.
    const { cashLeg: untagged, loanLeg } = await helpers.payLoan({
      accountId: account.id,
      loanId: loan.id,
      amount: 100,
    });
    const emptyList = await payLoanWithTags({ accountId: account.id, loanId: loan.id, tagIds: [] });
    const ownList = await payLoanWithTags({ accountId: account.id, loanId: loan.id, tagIds: [save.id, want.id] });
    expect(await tagsOf({ id: untagged.id })).toEqual([save.id]);
    expect(await tagsOf({ id: emptyList.id })).toEqual([save.id]);
    expect(await tagsOf({ id: ownList.id })).toEqual([save.id, want.id].toSorted());
    expect(await tagsOf({ id: loanLeg.id })).toEqual([]);

    // Re-pointing a payment to another loan adds that loan's tags; an edit keeping the loan adds nothing.
    const loanB = await createLoan({ paymentTagIds: [other.id, save.id] });
    await helpers.updateTransaction({
      id: ownList.id,
      payload: { destinationAccountId: loanB.id as RecordId, destinationAmount: 100 },
      raw: true,
    });
    expect(await tagsOf({ id: ownList.id })).toEqual([save.id, want.id, other.id].toSorted());
    await helpers.updateTransaction({
      id: ownList.id,
      payload: { destinationAccountId: loanB.id as RecordId, tagIds: [want.id] },
      raw: true,
    });
    expect(await tagsOf({ id: ownList.id })).toEqual([want.id]);

    // The loan's tags fill the row only up to the 20-tag cap, so the row stays editable.
    const ownTags = await Promise.all(Array.from({ length: 19 }, (_, index) => createTag(`Cap ${index}`)));
    const capped = await payLoanWithTags({
      accountId: account.id,
      loanId: loanB.id,
      tagIds: ownTags.map((tag) => tag.id),
    });
    const cappedTags = await tagsOf({ id: capped.id });
    expect(cappedTags).toHaveLength(20);
    expect(cappedTags).toEqual(expect.arrayContaining(ownTags.map((tag) => tag.id)));
    const cappedEdit = await helpers.updateTransaction({
      id: capped.id,
      payload: { note: 'still editable', tagIds: cappedTags },
    });
    expect(cappedEdit.statusCode).toBe(200);

    // A loan without tags adds nothing.
    const plainPayment = await payLoanWithTags({ accountId: account.id, loanId: plainLoan.id, tagIds: [want.id] });
    expect(await tagsOf({ id: plainPayment.id })).toEqual([want.id]);

    // Linking an existing tagged expense.
    const linked = await createTaggedExpense({ accountId: account.id, tagIds: [want.id] });
    await helpers.linkLoanPayments({ id: loan.id, transactionIds: [linked.id], raw: true });
    expect(await tagsOf({ id: linked.id })).toEqual([save.id, want.id].toSorted());

    // Converting an expense through the edit endpoint, with the tag list the edit dialog sends.
    const converted = await createTaggedExpense({ accountId: account.id });
    await helpers.updateTransaction({
      id: converted.id,
      payload: {
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        destinationAccountId: loan.id as RecordId,
        destinationAmount: 100,
        tagIds: [other.id],
      },
      raw: true,
    });
    expect(await tagsOf({ id: converted.id })).toEqual([save.id, other.id].toSorted());

    // Removing the loan tag from a payment sticks through later edits.
    await helpers.updateTransaction({ id: untagged.id, payload: { tagIds: [] }, raw: true });
    await helpers.updateTransaction({ id: untagged.id, payload: { note: 'edited', amount: 120 }, raw: true });
    expect(await tagsOf({ id: untagged.id })).toEqual([]);

    // Unlinking keeps the tags.
    await helpers.unlinkLoanPayment({ id: loan.id, transactionId: linked.id, raw: true });
    expect(await tagsOf({ id: linked.id })).toEqual([save.id, want.id].toSorted());

    // Loan edits: replace, omit (unchanged), clear.
    const replaced = await helpers.updateLoan({
      id: loan.id,
      payload: { paymentTagIds: [want.id, other.id] },
      raw: true,
    });
    expect(replaced.loanDetails.paymentTagIds.toSorted()).toEqual([want.id, other.id].toSorted());
    const renamed = await helpers.updateLoan({ id: loan.id, payload: { name: 'Renamed' }, raw: true });
    expect(renamed.loanDetails.paymentTagIds.toSorted()).toEqual([want.id, other.id].toSorted());
    const afterReplace = await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 100 });
    expect(await tagsOf({ id: afterReplace.cashLeg.id })).toEqual([want.id, other.id].toSorted());
    // Existing payments keep the tags they got.
    expect(await tagsOf({ id: emptyList.id })).toEqual([save.id]);

    const cleared = await helpers.updateLoan({ id: loan.id, payload: { paymentTagIds: [] }, raw: true });
    expect(cleared.loanDetails.paymentTagIds).toEqual([]);
    const afterClear = await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 100 });
    expect(await tagsOf({ id: afterClear.cashLeg.id })).toEqual([]);
  });

  it("rejects another user's tags, drops a deleted tag, and gives another user's payment no tags", async () => {
    const [save, want] = await Promise.all([createTag('Saving'), createTag('Treat')]);
    const account = await helpers.createAccount({ raw: true });
    const loan = await createLoan({ paymentTagIds: [save.id, want.id] });
    expect(loan.loanDetails.paymentTagIds.toSorted()).toEqual([save.id, want.id].toSorted());

    const member = await helpers.provisionSecondUserWithBaseCurrency();
    const foreignTag = await helpers.asUser({ cookies: member.cookies, fn: () => createTag('Foreign') });

    const loansBefore = (await helpers.getLoans({ raw: true })).map((row) => row.id);
    const rejectedCreate = await helpers.createLoan({
      payload: helpers.buildCreateLoanPayload({ paymentTagIds: [foreignTag.id] }),
    });
    const rejectedUpdate = await helpers.updateLoan({
      id: loan.id,
      payload: { name: 'Renamed', paymentTagIds: [save.id, foreignTag.id] },
    });
    for (const [name, res] of Object.entries({ rejectedCreate, rejectedUpdate })) {
      expect({ name, status: res.statusCode, response: res.body.response }).toEqual({
        name,
        status: 422,
        response: expect.objectContaining({
          code: API_ERROR_CODES.validationError,
          message: t({ key: 'payees.defaultTagsNotOwned' }),
        }),
      });
    }
    const tooMany = await helpers.updateLoan({
      id: loan.id,
      payload: { paymentTagIds: Array.from({ length: 21 }, () => save.id) },
    });
    expect(tooMany.statusCode).toBe(422);
    expect((tooMany.body.response as unknown as { message: string }).message).toContain('Maximum 20 tags allowed');

    expect((await helpers.getLoans({ raw: true })).map((row) => row.id)).toEqual(loansBefore);
    const unchanged = await helpers.getLoanById({ id: loan.id, raw: true });
    expect(unchanged.name).toBe(loan.name);
    expect(unchanged.loanDetails.paymentTagIds.toSorted()).toEqual([save.id, want.id].toSorted());

    // Duplicate ids are stored once, and a loan without payments deletes along with its tags.
    const spare = await createLoan();
    const deduped = await helpers.updateLoan({
      id: spare.id,
      payload: { paymentTagIds: [want.id, want.id] },
      raw: true,
    });
    expect(deduped.loanDetails.paymentTagIds).toEqual([want.id]);
    expect((await helpers.deleteLoan({ id: spare.id })).statusCode).toBe(204);

    // Deleting a tag drops it from the loan; payments still record.
    await helpers.deleteTag({ id: save.id, raw: true });
    expect((await helpers.getLoanById({ id: loan.id, raw: true })).loanDetails.paymentTagIds).toEqual([want.id]);
    const { cashLeg } = await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 100 });
    expect(await tagsOf({ id: cashLeg.id })).toEqual([want.id]);

    // A household member paying the owner's loan: tags are per user, so none are added.
    const owner = await helpers.findAppUserByEmail({ email: 'test1@test.local' });
    const invitation = await helpers.createHouseholdInvitation({ ownerUserId: owner.id, inviteeEmail: member.email });
    const memberPaymentTags = await helpers.asUser({
      cookies: member.cookies,
      fn: async () => {
        await helpers.acceptShareInvitation({ token: invitation.token, raw: true });
        const memberAccount = await helpers.createAccount({ raw: true });
        const memberCategory = await helpers.addCustomCategory({ name: 'Member loan', color: '#888888', raw: true });
        const payment = await helpers.payLoan({
          accountId: memberAccount.id,
          loanId: loan.id,
          amount: 100,
          categoryId: memberCategory.id,
        });
        return tagsOf({ id: payment.cashLeg.id });
      },
    });
    expect(memberPaymentTags).toEqual([]);
  });
});
