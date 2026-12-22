import { isLoanOverpayment } from '@/common/utils/loan-payment';
import type { ValidationRule, ValidationRuleCollection } from '@vuelidate/core';
import { helpers, minValue, required } from '@vuelidate/validators';
import { type MaybeRefOrGetter, toValue } from 'vue';
import type { ComposerTranslation } from 'vue-i18n';

const isEmpty = (value: unknown) => value == null || value === '';

/** A bare `{}` beside a rule object collapses the field's state type to `{}`, which rejects `null`. */
export const NO_LOAN_RULES: ValidationRuleCollection = {};

/**
 * Vuelidate rules shared by every form that records a loan payment. `principal` and
 * `interest` apply same-currency; `targetAmount` is the loan-side amount cross-currency.
 * Pass changing inputs as getters, so the validators read them when they run.
 */
export const getLoanPaymentRules = ({
  t,
  amount,
  minAmount,
  maxPayment,
  formattedMaxPayment,
  decimals,
  isPreAnchor,
  isInterestWithinRemainder,
  requiredRule = required,
}: {
  t: ComposerTranslation;
  /** The payment's amount in its source currency. */
  amount: MaybeRefOrGetter<unknown>;
  minAmount: number;
  maxPayment: MaybeRefOrGetter<number>;
  formattedMaxPayment: MaybeRefOrGetter<string>;
  /** Decimals of the loan currency. */
  decimals: MaybeRefOrGetter<number>;
  /** The backend exempts a payment dated before the loan's balance anchor from the overpay guard. */
  isPreAnchor: MaybeRefOrGetter<boolean>;
  isInterestWithinRemainder: MaybeRefOrGetter<boolean>;
  requiredRule?: ValidationRule;
}) => {
  const notOverpay = helpers.withMessage(
    () => t('dialogs.loanPayment.overpayError', { max: toValue(formattedMaxPayment) }),
    (value: unknown) =>
      toValue(isPreAnchor) ||
      isEmpty(value) ||
      !isLoanOverpayment({ amount: Number(value), maxPayment: toValue(maxPayment), decimals: toValue(decimals) }),
  );

  return {
    principal: {
      required: requiredRule,
      // Zero is an interest-only payment.
      minValue: minValue(0),
      notAboveAmount: helpers.withMessage(
        () => t('dialogs.loanPayment.principalAboveAmountError'),
        (value: unknown) => isEmpty(value) || isEmpty(toValue(amount)) || Number(value) <= Number(toValue(amount)),
      ),
      notOverpay,
    },
    interest: {
      notAboveRemainder: helpers.withMessage(
        () => t('dialogs.loanPayment.interestAboveRemainderError'),
        () => toValue(isInterestWithinRemainder),
      ),
    },
    targetAmount: { required: requiredRule, minValue: minValue(minAmount), notOverpay },
  };
};
