import { listCustomSecurities } from '@services/investments/custom-securities/custom-securities.service';

import { defineTool } from '../define-tool';

export const listCustomSecuritiesTool = defineTool({
  name: 'list_custom_securities',
  toolset: 'investments',
  access: 'read',
  description:
    "List the user's custom investments (securities they defined themselves, which search_securities does not return). Each has its id (the securityId other investment tools take), symbol, name, currency, type, latest price with its date (null while it has none) and the portfolios that hold or traded it.",
  run: ({ userId }) => listCustomSecurities({ userId }),
});
