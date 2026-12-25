import { createTransaction, editTransaction, linkTransactions } from '@/api';
import { uploadTransactionAttachment } from '@/api/attachments';
import { accountToPortfolioTransfer, linkTransactionToPortfolio } from '@/api/portfolios';
import { OUT_OF_WALLET_ACCOUNT_MOCK, VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import { useNotificationCenter } from '@/components/notification-center';
import { useUnlinkLoanPayment } from '@/composable/data-queries/loans';
import { invalidateTransferRelatedQueries } from '@/composable/data-queries/portfolio-transfers';
import { i18n } from '@/i18n';
import { ApiErrorResponseError, extractApiErrorMessage, isApiErrorWithCode } from '@/js/errors';
import { trackAnalyticsEvent } from '@/lib/posthog';
import { captureException } from '@/lib/sentry';
import { useOnboardingStore } from '@/stores/onboarding';
import { API_ERROR_CODES, type TransactionModel } from '@bt/shared/types';
import { useMutation, useQueryClient } from '@tanstack/vue-query';

import { isLoanLinkRemoval } from '../helpers';
import type { UI_FORM_STRUCT } from '../types';
import {
  applyOptimisticTransactionUpdate,
  buildOptimisticTransaction,
  getFormSideAccounts,
  hasPaymentParts,
  prepareTxCreationParams,
  prepareTxDetailsParams,
  prepareTxUpdationParams,
  rollbackOptimisticUpdate,
} from '../utils';

interface SubmitTransactionParams {
  form: UI_FORM_STRUCT;
  isFormCreation: boolean;
  isTransferTx: boolean;
  isCurrenciesDifferent: boolean;
  isOriginalRefundsOverriden: boolean;
  isRecordBankLocked: boolean;
  transaction?: TransactionModel;
  oppositeTransaction?: TransactionModel | null;
  linkedTransaction?: TransactionModel | null;
  /** Files picked before the row existed; uploaded right after creation. */
  pendingAttachments?: File[];
  /** Files for the "To" side when it has its own; unset, both sides get `pendingAttachments`. */
  pendingToSideAttachments?: File[];
  /** The row's money is managed elsewhere, so only its details are saved. */
  isDetailsOnly?: boolean;
}

interface OptimisticUpdateContext {
  previousQueries: Map<string, unknown>;
}

export function useSubmitTransaction({
  onSuccess,
}: {
  onSuccess: (result: { created?: TransactionModel; attachmentsFailed?: boolean }) => void;
}) {
  const queryClient = useQueryClient();
  const { addErrorNotification } = useNotificationCenter();
  const unlinkLoanPaymentMutation = useUnlinkLoanPayment();

  return useMutation({
    mutationFn: async (params: SubmitTransactionParams) => {
      const {
        form,
        isFormCreation,
        isTransferTx,
        isCurrenciesDifferent,
        isOriginalRefundsOverriden,
        isRecordBankLocked,
        transaction,
        oppositeTransaction,
        linkedTransaction,
        pendingAttachments = [],
        pendingToSideAttachments,
        isDetailsOnly = false,
      } = params;

      if (isDetailsOnly) {
        await editTransaction(prepareTxDetailsParams({ form, transaction: transaction! }));
        return {};
      }

      if (isFormCreation) {
        if (isTransferTx && form.toPortfolio) {
          await accountToPortfolioTransfer({
            portfolioId: form.toPortfolio.id,
            accountId: form.account!.id,
            amount: String(form.amount!),
            date: form.time.toISOString().split('T')[0]!,
            description: form.note,
          });
          return {};
        }

        const created: TransactionModel[] = await createTransaction(
          prepareTxCreationParams({
            form,
            isTransferTx,
            isCurrenciesDifferent,
          }),
        );
        // The row is already saved, so a failed upload is reported without failing the submit.
        // Each transfer leg gets its own copy, so deleting it from one leg keeps the other.
        let attachmentsFailed = false;
        for (const [index, tx] of created.entries()) {
          const files = index === 0 ? pendingAttachments : (pendingToSideAttachments ?? pendingAttachments);
          for (const file of files) {
            try {
              await uploadTransactionAttachment({ transactionId: tx.id, file });
            } catch (error) {
              attachmentsFailed = true;
              // The API client already announces an expired session on 401 and toasts the 402.
              if (
                isApiErrorWithCode(error, API_ERROR_CODES.unauthorized) ||
                isApiErrorWithCode(error, API_ERROR_CODES.planRequired)
              ) {
                continue;
              }
              addErrorNotification(
                extractApiErrorMessage(error) ||
                  i18n.global.t('dialogs.manageTransaction.form.attachments.errors.upload'),
              );
            }
          }
        }
        // A transfer's two legs give no single row a caller could act on.
        return { created: isTransferTx ? undefined : created[0], attachmentsFailed };
      } else if (linkedTransaction) {
        await linkTransactions({
          ids: [[transaction!.id, linkedTransaction.id]],
        });
        return {};
      } else if (isTransferTx && form.toPortfolio && transaction) {
        await linkTransactionToPortfolio({
          transactionId: transaction.id,
          portfolioId: form.toPortfolio.id,
          affectsCash: !form.portfolioCashAlreadyReflected,
        });
        return {};
      } else {
        const updationParams = prepareTxUpdationParams({
          form,
          transaction: transaction!,
          oppositeTransaction,
          linkedTransaction,
          isTransferTx,
          isRecordBankLocked,
          isCurrenciesDifferent,
          isOriginalRefundsOverriden,
        });
        if (!isLoanLinkRemoval({ form, transaction })) {
          await editTransaction(updationParams);
          return {};
        }
        await unlinkLoanPaymentMutation.mutateAsync({
          id: oppositeTransaction!.accountId,
          transactionId: transaction!.id,
        });
        try {
          await editTransaction(updationParams);
        } catch (error) {
          // The pair is gone, so the open form is stale: report it and let onSuccess close the dialog.
          addErrorNotification(i18n.global.t('dialogs.manageTransaction.loanPayment.unlinkedEditFailed'));
          captureException({ error, context: { source: 'unlinkedLoanPaymentEdit', transactionId: transaction!.id } });
        }
        return {};
      }
    },
    onMutate: async (params): Promise<OptimisticUpdateContext | undefined> => {
      const { form, isFormCreation, transaction, isRecordBankLocked, linkedTransaction, isTransferTx, isDetailsOnly } =
        params;

      // Only apply optimistic updates for edits (not creation, linking, or portfolio conversion)
      if (isFormCreation || isDetailsOnly || linkedTransaction || !transaction || (isTransferTx && form.toPortfolio)) {
        return undefined;
      }
      // The optimistic row can't rebuild paymentParts/paymentTotal, so these wait for the refetch.
      if (hasPaymentParts({ transaction }) || form.paymentLegs?.length) return undefined;
      // The other side and a loan link change server-side, which the optimistic row can't show.
      if (getFormSideAccounts({ form }) || form.loan) return undefined;

      // Cancel any outgoing refetches to prevent overwriting optimistic update
      await queryClient.cancelQueries({ queryKey: [VUE_QUERY_GLOBAL_PREFIXES.transactionChange] });

      // Build the optimistically updated transaction
      const updatedTransaction = buildOptimisticTransaction({
        form,
        transaction,
        isRecordBankLocked,
      });

      // Apply optimistic update to all relevant caches
      const context = applyOptimisticTransactionUpdate({
        queryClient,
        transactionId: transaction.id,
        updatedTransaction,
      });

      return context;
    },
    onSuccess: (data, params) => {
      queryClient.invalidateQueries({ queryKey: [VUE_QUERY_GLOBAL_PREFIXES.transactionChange] });

      if (params.isTransferTx && params.form.toPortfolio) {
        invalidateTransferRelatedQueries(queryClient);
      }

      // Loan caches need no extra handling: their keys are prefixed with
      // transactionChange, so the blanket invalidation above already covers
      // both the new destination and any previous loan the payment moved off.

      // Mark onboarding tasks as complete
      const onboardingStore = useOnboardingStore();

      if (params.isFormCreation) {
        const transactionType = params.isTransferTx
          ? 'transfer'
          : (params.form.amount ?? 0) >= 0
            ? 'income'
            : 'expense';
        trackAnalyticsEvent({
          event: 'transaction_created',
          properties: { transaction_type: transactionType },
        });

        onboardingStore.completeTask('add-transaction');

        // Mark transfer task if this was a transfer
        if (params.isTransferTx) {
          onboardingStore.completeTask('create-transfer');
        }
      }

      // Mark link-transactions task when linking existing transactions
      if (params.linkedTransaction) {
        onboardingStore.completeTask('link-transactions');
      }

      // Mark link-refund task when refund relationships are set
      if (params.form.refundsTx?.length || params.form.refundedByTxs?.length) {
        onboardingStore.completeTask('link-refund');
      }

      // Mark split-transaction task when transaction has splits
      if (params.form.splits && params.form.splits.length > 0) {
        onboardingStore.completeTask('split-transaction');
      }

      // Mark transfer-out-of-wallet task when source or destination is "out of wallet"
      if (
        params.form.account?.id === OUT_OF_WALLET_ACCOUNT_MOCK.id ||
        params.form.toAccount?.id === OUT_OF_WALLET_ACCOUNT_MOCK.id
      ) {
        onboardingStore.completeTask('mark-transfer-out');
      }

      onSuccess(data);
    },
    onError: (error, _, context) => {
      // Rollback optimistic update on error
      if (context) {
        rollbackOptimisticUpdate({ queryClient, context });
      }

      if (error instanceof ApiErrorResponseError) {
        addErrorNotification(error.data.message ?? error.message);
      } else {
        // eslint-disable-next-line no-console
        console.error(error);
        addErrorNotification(i18n.global.t('common.transactions.submit.unexpectedError'));
      }
    },
  });
}
