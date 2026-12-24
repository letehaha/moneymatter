import { FEATURES } from '@bt/shared/types';
import {
  createCustomSecurityBodySchema,
  createCustomSecurityFields,
} from '@controllers/investments/custom-securities.schemas';
import { createCustomSecurity } from '@services/investments/custom-securities/custom-securities.service';

import { defineTool } from '../define-tool';

export const createCustomSecurityTool = defineTool({
  name: 'create_custom_security',
  toolset: 'investments',
  access: 'write',
  feature: FEATURES.custom_investments,
  description:
    "Create a custom investment: a security no market lists, such as a private fund, employer stock or a local bond, private to the user. Try search_securities first, because a listed security gets its prices automatically and this one never does. Returns it with its id: pass that id as securityId to create_holding to add it to a portfolio, and as id to set_custom_security_prices to give it prices. A ticker already used by another of the user's custom investments is refused.",
  input: createCustomSecurityFields,
  run: ({ userId, args }) => createCustomSecurity({ userId, ...createCustomSecurityBodySchema.parse(args) }),
});
