import { getCategories } from '@services/categories.service';
import { isInArchive } from '@services/categories/category-hierarchy';

import { defineTool } from '../define-tool';

export const getCategoriesTool = defineTool({
  name: 'get_categories',
  toolset: 'core',
  access: 'read',
  description:
    'List all transaction categories. Returns category ID, name, color, icon, type (custom, or internal for system categories), parent ID for hierarchical categories, and isArchived (archived itself or through a parent).',
  run: async ({ userId }) => {
    const categories = await getCategories({ userId });
    const byId = new Map<string, (typeof categories)[number]>(categories.map((c) => [c.id, c]));

    return categories.map((c) => ({
      id: c.id,
      name: c.name,
      color: c.color,
      icon: c.icon,
      type: c.type,
      parentId: c.parentId,
      isArchived: isInArchive({ categoryId: c.id, byId }),
    }));
  },
});
