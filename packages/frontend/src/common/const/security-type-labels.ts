import { SECURITY_TYPE } from '@bt/shared/types/investments';

export const SECURITY_TYPE_LABEL_KEYS: Record<SECURITY_TYPE, string> = {
  [SECURITY_TYPE.stock]: 'portfolioDetail.analytics.securityTypes.stock',
  [SECURITY_TYPE.etf]: 'portfolioDetail.analytics.securityTypes.etf',
  [SECURITY_TYPE.mutual_fund]: 'portfolioDetail.analytics.securityTypes.mutualFund',
  [SECURITY_TYPE.bond]: 'portfolioDetail.analytics.securityTypes.bond',
  [SECURITY_TYPE.crypto]: 'portfolioDetail.analytics.securityTypes.crypto',
  [SECURITY_TYPE.option]: 'portfolioDetail.analytics.securityTypes.option',
  [SECURITY_TYPE.other]: 'portfolioDetail.analytics.securityTypes.other',
};
