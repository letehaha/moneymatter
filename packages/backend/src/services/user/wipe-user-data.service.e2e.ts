import {
  NOTIFICATION_TYPES,
  RESOURCE_TYPES,
  SHARE_PERMISSIONS,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { API_ERROR_CODES, API_RESPONSE_STATUS } from '@bt/shared/types/api';
import { VENTURE_CASH_FLOW_MODE, VENTURE_EVENT_TYPE } from '@bt/shared/types/venture';
import { describe, expect, it } from '@jest/globals';
import Accounts from '@models/accounts.model';
import BudgetLineGoals from '@models/budget-line-goals.model';
import BudgetLineGroups from '@models/budget-line-groups.model';
import BudgetLineNotes from '@models/budget-line-notes.model';
import BudgetLines from '@models/budget-lines.model';
import BudgetPlans from '@models/budget-plans.model';
import Categories from '@models/categories.model';
import ChatMessages from '@models/chat-messages.model';
import ChatThreads from '@models/chat-threads.model';
import GoalAccounts from '@models/goal-accounts.model';
import { connection } from '@models/index';
import PortfolioTransfers from '@models/investments/portfolio-transfers.model';
import ResourceShares from '@models/resource-shares.model';
import Tags from '@models/tags.model';
import Trackers from '@models/trackers.model';
import TransactionTemplateTags from '@models/transaction-template-tags.model';
import Transactions from '@models/transactions.model';
import Users from '@models/users.model';
import { BACKUP_TABLES, type BackupFileName } from '@services/backup/registry';
import { PNG_1X1_BYTES } from '@tests/fixtures/logo-images';
import * as helpers from '@tests/helpers';
import { randomUUID } from 'crypto';

const shareTracker = async () => {
  const tracker = await helpers.createTracker({ name: 'Groceries', raw: true });
  const recipient = await helpers.provisionSecondUserWithBaseCurrency();
  await helpers.shareTrackerWith({ trackerId: tracker.id, recipient, permission: SHARE_PERMISSIONS.write });
  return { tracker, recipient };
};

describe('User data wipe (POST /user/wipe-data)', () => {
  it('wipes user-owned data, hard-deletes paranoid models, reseeds defaults, and keeps better-auth records', async () => {
    const userBefore = await Users.findOne({ where: {} });
    expect(userBefore).not.toBeNull();
    const userId = userBefore!.id;
    const authUserId = userBefore!.authUserId;

    const account = await helpers.createAccount({ raw: true });
    const category = await helpers.addCustomCategory({ name: 'Wipe me', color: '#FF00FF', raw: true });
    await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: account.id,
        amount: 1000,
        transactionType: TRANSACTION_TYPES.expense,
        categoryId: category.id,
      }),
      raw: true,
    });
    const tracker = await helpers.createTracker({ name: 'Wipe tracker', limitAmount: 500, raw: true });
    const goal = await helpers.createGoal({
      payload: { name: 'Wipe goal', accounts: [{ accountId: account.id, sharePercent: 50 }] },
      raw: true,
    });
    // Soft-deleted on purpose: a paranoid row must be hard-deleted by the wipe too.
    const budgetPlan = await helpers.createBudgetPlan({ raw: true });
    const planId = budgetPlan.plan.id;
    const lineGroup = await helpers.createBudgetLineGroup({ planId, name: 'Wipe group', raw: true });
    const planLine = await helpers.createBudgetPlanLine({
      planId,
      payload: { name: 'Wipe line', categoryIds: [category.id], groupId: lineGroup.id },
      raw: true,
    });
    await helpers.setBudgetLineGoal({
      planId,
      lineId: planLine.id,
      payload: { frequency: 'every_period', behavior: 'budget_another', amount: 100 },
      raw: true,
    });
    const [planPeriod] = await helpers.listBudgetPlanPeriods({ planId, raw: true });
    await helpers.setBudgetLineNote({
      planId,
      periodId: planPeriod!.id,
      lineId: planLine.id,
      payload: { note: 'Wipe note' },
      raw: true,
    });
    await helpers.deleteBudgetPlan({ planId });
    const wipePortfolio = await helpers.createPortfolio({ payload: { name: 'Wipe portfolio' }, raw: true });
    const customSecurity = await helpers.createCustomSecurity({ raw: true });
    await helpers.createHolding({
      payload: { portfolioId: wipePortfolio.id, securityId: customSecurity.id },
      raw: true,
    });
    const tag = await helpers.createTag({ payload: { name: 'wipe-tag', color: '#123456' }, raw: true });
    const template = await helpers.createTransactionTemplate({
      payload: {
        name: 'Wipe template',
        transactionType: TRANSACTION_TYPES.expense,
        accountId: account.id,
        tagIds: [tag.id],
      },
      raw: true,
    });
    await helpers.createPayee({ payload: helpers.buildPayeePayload({ name: 'Wipe payee' }), raw: true });
    await helpers.addIgnoredName({ rawName: 'Wipe ignored merchant', raw: true });
    await helpers.addUserCurrencies({ currencyCodes: ['USD'], raw: true });
    await helpers.updateUserSettings({ settings: { locale: 'uk' } });

    // Venture chain: platform → deal → event. Paranoid soft-delete plus SET-NULL FKs
    // back to the parent make these the rows most likely to survive a wipe.
    const platform = await helpers.createVenturePlatform({ payload: { name: 'Wipe platform' }, raw: true });
    const deal = await helpers.createVentureDeal({
      payload: { name: 'Wipe deal', platformId: platform.id, currencyCode: 'USD' },
      raw: true,
    });
    await helpers.createVentureEvent({
      dealId: deal.id,
      payload: {
        type: VENTURE_EVENT_TYPE.nav_update,
        eventDate: '2026-06-24',
        cashFlowMode: VENTURE_CASH_FLOW_MODE.none,
        navAfter: '18500',
      },
      raw: true,
    });

    const wipeRes = await helpers.wipeUserData();
    expect(wipeRes.statusCode).toBe(200);
    expect(wipeRes.body.status).toBe(API_RESPONSE_STATUS.success);

    // Every owner-scoped table in the backup registry must be empty, including
    // paranoid ones (`paranoid: false` surfaces soft-deleted leftovers). Categories
    // and tags are reseeded below, so they are checked by id instead; the reseed also
    // writes a fresh settings row pointing at the new income category.
    const reseeded = new Set<BackupFileName>(['categories', 'tags', 'user-settings']);
    const leftovers: string[] = [];
    for (const def of BACKUP_TABLES) {
      if (def.scope.strategy !== 'userColumn' || reseeded.has(def.fileName)) continue;
      if (await def.model.count({ where: { [def.scope.column]: userId }, paranoid: false }))
        leftovers.push(def.fileName);
    }
    expect(leftovers).toEqual([]);
    expect(await BudgetPlans.findAll({ where: { userId }, paranoid: false })).toHaveLength(0);
    expect(await BudgetLineGroups.findAll({ where: { planId } })).toHaveLength(0);
    expect(await BudgetLines.findAll({ where: { planId } })).toHaveLength(0);
    expect(await BudgetLineGoals.findAll({ where: { lineId: planLine.id } })).toHaveLength(0);
    expect(await BudgetLineNotes.findAll({ where: { lineId: planLine.id } })).toHaveLength(0);
    expect(await TransactionTemplateTags.findAll({ where: { templateId: template.id } })).toHaveLength(0);
    expect(await Trackers.findAll({ where: { id: tracker.id } })).toHaveLength(0);
    expect(await GoalAccounts.findAll({ where: { goalId: goal.id } })).toHaveLength(0);

    // Custom category is gone but defaults are reseeded. The user gets a fresh-start state,
    // not an empty-state — opening the app after a wipe shouldn't force them to recreate
    // common categories like Food/Transport.
    expect(await Categories.findByPk(category.id)).toBeNull();
    const categoriesAfter = await Categories.findAll({ where: { userId } });
    expect(categoriesAfter.length).toBeGreaterThan(0);

    // Tags follow the same reseed pattern — custom tag gone, defaults present.
    expect(await Tags.findByPk(tag.id)).toBeNull();
    const tagsAfter = await Tags.findAll({ where: { userId } });
    expect(tagsAfter.length).toBeGreaterThan(0);

    const settingsAfter = await helpers.getUserSettings({ raw: true });
    expect(settingsAfter.locale).toBe('en');
    expect(settingsAfter.incomeCategoryIds).toStrictEqual([categoriesAfter.find((item) => item.key === 'income')!.id]);

    const userAfter = await Users.findByPk(userId);
    expect(userAfter).not.toBeNull();
    // defaultCategoryId now points at one of the reseeded categories rather than null —
    // the user has a fresh-start default the same way a brand-new signup does.
    expect(userAfter!.defaultCategoryId).not.toBeNull();
    expect(Number(userAfter!.totalBalance)).toBe(0);

    const [baUserRow] = await connection.sequelize.query('SELECT id FROM ba_user WHERE id = :authUserId', {
      replacements: { authUserId },
    });
    expect((baUserRow as { id: string }[]).length).toBe(1);

    const [baSessionRow] = await connection.sequelize.query('SELECT id FROM ba_session WHERE "userId" = :authUserId', {
      replacements: { authUserId },
    });
    expect((baSessionRow as { id: string }[]).length).toBeGreaterThanOrEqual(1);

    // Subsequent authenticated request on the same cookies still resolves the user.
    const meRes = await helpers.makeRequest({ method: 'get', url: '/user' });
    expect(meRes.statusCode).toBe(200);
  }, 60_000);

  it('deletes the chat history of the wiped user and leaves other users’ threads alone', async () => {
    const userId = (await Users.findOne({ where: { username: 'test1' } }))!.id;
    const thread = await helpers.createChatThread({ title: 'Wipe me', raw: true });
    await ChatMessages.create({
      threadId: thread.id,
      userId,
      role: 'user',
      status: 'complete',
      parts: [{ type: 'text', id: randomUUID(), text: 'remember this' }],
      plainText: 'remember this',
    });
    const pinned = await helpers.createChatThread({ title: 'Pinned too', raw: true });
    await helpers.updateChatThread({ threadId: pinned.id, payload: { pinned: true } });
    const other = await helpers.provisionSecondUserWithBaseCurrency();
    const otherThread = await helpers.asUser({
      cookies: other.cookies,
      fn: () => helpers.createChatThread({ title: 'Not yours', raw: true }),
    });

    const wipeRes = await helpers.wipeUserData();
    expect(wipeRes.statusCode).toBe(200);

    expect(await ChatThreads.count({ where: { userId } })).toBe(0);
    expect(await ChatMessages.count({ where: { userId } })).toBe(0);
    expect((await helpers.listChatThreads({ raw: true })).threads).toEqual([]);
    expect((await helpers.getChatThread({ threadId: thread.id })).statusCode).toBe(404);
    const stillThere = await helpers.asUser({
      cookies: other.cookies,
      fn: () => helpers.listChatThreads({ raw: true }),
    });
    expect(stillThere.threads.map((item) => item.id)).toEqual([otherThread.id]);
  }, 60_000);

  it('wipes when PortfolioTransfers has an orphaned transactionId from a prior failed wipe', async () => {
    // Regression for a production failure: a previous wipe aborted mid-flight and left
    // PortfolioTransfers rows whose transactionId pointed at a Transaction that no longer
    // exists. PT.transactionId is FK with `ON DELETE SET NULL`. When the subsequent wipe
    // destroyed Accounts → cascaded to Transactions, Postgres re-validated the SET NULL
    // chain on PT, tripped on the dangling reference, and aborted the whole wipe.
    //
    // The orphan state isn't reachable through the public API (FK validation blocks
    // INSERT with a non-existent transactionId). Reproduce it by toggling Postgres'
    // session_replication_role to 'replica' for the insert — same row shape that prior
    // crashed wipes left behind.
    const userBefore = await Users.findOne({ where: {} });
    const userId = userBefore!.id;

    const account = await helpers.createAccount({ raw: true });
    const portfolio = await helpers.createPortfolio({ payload: { name: 'PT-orphan portfolio' }, raw: true });

    const orphanTxId = randomUUID();
    const orphanPtId = randomUUID();
    await connection.sequelize.query(
      `SET session_replication_role = 'replica';
       INSERT INTO "PortfolioTransfers"
         (id, "userId", "fromAccountId", "toPortfolioId", amount, "refAmount", "currencyCode", date, "transactionId", "createdAt", "updatedAt")
       VALUES
         (:ptId, :userId, :accountId, :portfolioId, 100, 100, 'USD', '2026-01-01', :txId, NOW(), NOW());
       SET session_replication_role = 'origin';`,
      {
        replacements: {
          ptId: orphanPtId,
          userId,
          accountId: account.id,
          portfolioId: portfolio.id,
          txId: orphanTxId,
        },
      },
    );

    const wipeRes = await helpers.wipeUserData();
    expect(wipeRes.statusCode).toBe(200);
    expect(await PortfolioTransfers.findAll({ where: { userId } })).toHaveLength(0);
  });

  it('converts cross-user transfer legs to out_of_wallet when the owner wipes', async () => {
    // Secondary joins primary's household and uses the write access to push money into
    // primary's account, creating a cross-user transfer pair. When primary wipes, the
    // partner leg on secondary's account must convert to standalone — without the
    // conversion, secondary would be left with a leg pointing at a transferId that no
    // longer exists (orphan half-transfer).
    const primaryAccount = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ name: 'Primary A', initialBalance: 10000 }),
      raw: true,
    });
    const primaryUser = await helpers.findAppUserByEmail({ email: 'test1@test.local' });

    const secondary = await helpers.provisionSecondUserWithBaseCurrency();
    const { secondaryAccount, secondaryCategoryId } = await helpers.asUser({
      cookies: secondary.cookies,
      fn: async () => {
        const acc = await helpers.createAccount({
          payload: helpers.buildAccountPayload({ name: 'Secondary B', initialBalance: 2000 }),
          raw: true,
        });
        const categories = await helpers.getCategoriesList();
        return { secondaryAccount: acc, secondaryCategoryId: categories[0]!.id };
      },
    });

    const householdInvite = await helpers.createHouseholdInvitation({
      ownerUserId: primaryUser.id,
      inviteeEmail: secondary.email,
    });
    await helpers.asUser({
      cookies: secondary.cookies,
      fn: () => helpers.acceptShareInvitation({ token: householdInvite.token, raw: true }),
    });

    const [secondaryLeg, primaryLeg] = await helpers.asUser({
      cookies: secondary.cookies,
      fn: () =>
        helpers.createTransaction({
          payload: {
            ...helpers.buildTransactionPayload({
              accountId: secondaryAccount.id,
              amount: 5000,
              transactionType: TRANSACTION_TYPES.expense,
              categoryId: secondaryCategoryId,
            }),
            transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
            destinationAmount: 5000,
            destinationAccountId: primaryAccount.id,
          },
          raw: true,
        }),
    });
    expect(secondaryLeg!.transferId).toBeTruthy();
    expect(secondaryLeg!.transferId).toBe(primaryLeg!.transferId);

    // Household membership means primary owns a shared household resource, so the wipe
    // needs an explicit acknowledgement to proceed.
    const wipeRes = await helpers.wipeUserData({ acknowledgeSharing: true });
    expect(wipeRes.statusCode).toBe(200);

    // Primary's leg dies with the account.
    expect(await Transactions.findByPk(primaryLeg!.id)).toBeNull();

    // Secondary's leg survives as a standalone, with its transferId cleared and nature
    // flipped to out_of_wallet. The note carries the counterpart account name as a paper
    // trail of where the funds went.
    const secondaryLegAfter = await Transactions.findByPk(secondaryLeg!.id);
    expect(secondaryLegAfter).not.toBeNull();
    expect(secondaryLegAfter!.transferNature).toBe(TRANSACTION_TRANSFER_NATURE.transfer_out_wallet);
    expect(secondaryLegAfter!.transferId).toBeNull();
    expect(secondaryLegAfter!.note).toContain('Primary A');
  });

  it("keeps rows the wiper created on another user's shared account", async () => {
    // Transactions carry the creator's userId. Secondary's expense on primary's account is
    // primary's financial data, so secondary wiping their own data must leave it alone.
    const primaryAccount = await helpers.createAccount({ raw: true });
    const primaryUser = await helpers.findAppUserByEmail({ email: 'test1@test.local' });
    const primaryCategoryId = (await helpers.getCategoriesList())[0]!.id;

    const secondary = await helpers.provisionSecondUserWithBaseCurrency();
    const householdInvite = await helpers.createHouseholdInvitation({
      ownerUserId: primaryUser.id,
      inviteeEmail: secondary.email,
    });
    const tx = await helpers.asUser({
      cookies: secondary.cookies,
      fn: async () => {
        await helpers.acceptShareInvitation({ token: householdInvite.token, raw: true });
        const [created] = await helpers.createTransaction({
          payload: helpers.buildTransactionPayload({
            accountId: primaryAccount.id,
            amount: 700,
            transactionType: TRANSACTION_TYPES.expense,
            categoryId: primaryCategoryId,
          }),
          raw: true,
        });
        const upload = await helpers.uploadAttachment({ transactionId: created!.id, file: PNG_1X1_BYTES });
        expect(upload.statusCode).toBe(201);
        const wipeRes = await helpers.wipeUserData();
        expect(wipeRes.statusCode).toBe(200);
        return { ...created!, attachmentId: upload.response!.id };
      },
    });

    const secondaryUser = await helpers.findAppUserByEmail({ email: secondary.email });
    const txAfter = await Transactions.findByPk(tx.id);
    expect(txAfter).not.toBeNull();
    expect(txAfter!.accountId).toBe(primaryAccount.id);
    expect(txAfter!.userId).toBe(secondaryUser.id);

    expect(await helpers.listAttachments({ transactionId: tx.id, raw: true })).toEqual([
      expect.objectContaining({ id: tx.attachmentId }),
    ]);
    expect((await helpers.downloadAttachment({ id: tx.attachmentId })).statusCode).toBe(200);
  });

  it('returns 409 when user owns shared resources and acknowledgeSharing is false', async () => {
    const account = await helpers.createAccount({ raw: true });
    const recipient = await helpers.provisionSecondUserWithBaseCurrency();
    const invitation = await helpers.createShareInvitation({
      inviteeEmail: recipient.email,
      resourceType: RESOURCE_TYPES.account,
      resourceId: account.id,
      permission: SHARE_PERMISSIONS.read,
      raw: true,
    });
    await helpers.asUser({
      cookies: recipient.cookies,
      fn: () => helpers.acceptShareInvitation({ token: invitation.token, raw: true }),
    });

    const wipeRes = await helpers.wipeUserData();
    expect(wipeRes.statusCode).toBe(409);
    expect(wipeRes.body.response.code).toBe(API_ERROR_CODES.wipeDataSharingAcknowledgementRequired);
    expect(wipeRes.body.response.details).toMatchObject({
      sharedResources: {
        accounts: expect.arrayContaining([
          expect.objectContaining({ id: String(account.id), recipientUserId: expect.any(Number) }),
        ]),
      },
    });

    // Account still exists — the 409 path is a no-op.
    expect(await Accounts.findAll({ where: { id: account.id } })).toHaveLength(1);
  });

  it('wipes when acknowledgeSharing=true even with shared resources', async () => {
    const account = await helpers.createAccount({ raw: true });
    const recipient = await helpers.provisionSecondUserWithBaseCurrency();
    const invitation = await helpers.createShareInvitation({
      inviteeEmail: recipient.email,
      resourceType: RESOURCE_TYPES.account,
      resourceId: account.id,
      permission: SHARE_PERMISSIONS.read,
      raw: true,
    });
    await helpers.asUser({
      cookies: recipient.cookies,
      fn: () => helpers.acceptShareInvitation({ token: invitation.token, raw: true }),
    });

    const wipeRes = await helpers.wipeUserData({ acknowledgeSharing: true });
    expect(wipeRes.statusCode).toBe(200);

    expect(await Accounts.findAll({ where: { id: account.id } })).toHaveLength(0);
    const shares = await ResourceShares.findAll({
      where: { resourceType: RESOURCE_TYPES.account, resourceId: String(account.id) },
    });
    expect(shares).toHaveLength(0);
  });

  describe('shared trackers', () => {
    it('returns 409 listing the tracker when the user only shares a tracker', async () => {
      const { tracker } = await shareTracker();

      const wipeRes = await helpers.wipeUserData();

      expect(wipeRes.statusCode).toBe(409);
      expect(wipeRes.body.response.code).toBe(API_ERROR_CODES.wipeDataSharingAcknowledgementRequired);
      expect(wipeRes.body.response.details).toMatchObject({
        sharedResources: {
          accounts: [],
          households: [],
          trackers: [
            expect.objectContaining({ id: tracker.id, name: 'Groceries', recipientUserId: expect.any(Number) }),
          ],
        },
      });
      expect(await helpers.getTrackerById({ id: tracker.id, raw: true })).toMatchObject({ id: tracker.id });
    });

    it('notifies tracker recipients when the owner wipes their data', async () => {
      const { tracker, recipient } = await shareTracker();

      const wipeRes = await helpers.wipeUserData({ acknowledgeSharing: true });
      expect(wipeRes.statusCode).toBe(200);

      const notifications = await helpers.asUser({
        cookies: recipient.cookies,
        fn: () => helpers.getNotifications({ type: NOTIFICATION_TYPES.shareOwnerTrackerDeleted, raw: true }),
      });
      expect(notifications).toHaveLength(1);
      expect(notifications[0]!.payload).toMatchObject({
        resourceType: RESOURCE_TYPES.tracker,
        resourceId: tracker.id,
        resourceName: 'Groceries',
      });
    });
  });
});
