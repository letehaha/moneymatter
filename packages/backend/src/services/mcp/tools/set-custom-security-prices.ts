import { CUSTOM_SECURITY_LIMITS } from '@bt/shared/types';
import { recordId } from '@common/lib/zod/custom-types';
import { customSecurityPricesSchema } from '@controllers/investments/custom-securities.schemas';
import { saveCustomSecurityPrices } from '@services/investments/custom-securities/custom-security-prices.service';

import { defineTool } from '../define-tool';

export const setCustomSecurityPricesTool = defineTool({
  name: 'set_custom_security_prices',
  toolset: 'investments',
  access: 'write',
  description: `Upload prices of a custom investment, one per day, for one day or a whole history. A day that already has a price gets the new one, and other days stay as they are. Each price applies until the next one, so portfolio values on past days follow. At most ${CUSTOM_SECURITY_LIMITS.maxPricesPerRequest} prices per call: split a longer history into several calls. All prices of a call are saved, or none. Only for the user's custom investments. Returns the investment with its latest price; read the history with get_security_prices (this id as securityId, plus from for prices older than a year).`,
  input: {
    id: recordId().describe('Custom investment ID (from list_custom_securities or create_custom_security)'),
    prices: customSecurityPricesSchema.describe('Prices to save, each date once'),
  },
  run: ({ userId, args }) => saveCustomSecurityPrices({ userId, ...args }),
});
