import type { LegFilters } from '@bt/shared/transactions/leg-filters';
import type { PivotRowDimension, TRANSACTION_TYPES } from '@bt/shared/types';
import Payees from '@models/payees.model';
import Tags from '@models/tags.model';
import Transactions from '@models/transactions.model';
import { EMPTY_LOGO_FIELDS, serializeLogoFields } from '@root/serializers/logo-fields.serializer';
import { AccessibleCategoryInfo } from '@services/categories/get-accessible-category-map.service';
import { getMatchedShares } from '@services/transactions/matched-legs';
import { Includeable, Op } from 'sequelize';

import { computeCategoryAllocations } from '../category-allocation';
import { resolveWholeTxRefunds } from './refunds';
import {
  PivotReportRowMinor,
  UNASSIGNED_ID,
  UNASSIGNED_LABEL,
  UNKNOWN_PAYEE_LABEL,
  UNCATEGORIZED_ID,
  UNTAGGED_ID,
  UNTAGGED_LABEL,
  assembleFlatRows,
  assembleSubcategoryRows,
  resolveCategoryMeta,
} from './rows';

/** Everything a dimension needs to fold the loaded transactions into cells. */
interface PivotAggregateContext {
  transactions: Transactions[];
  columnKeys: string[];
  bucketIndexForTime: (time: Date) => number;
  categoryMap: Map<string, AccessibleCategoryInfo>;
  getRootCategoryId: (categoryId: string) => string;
  /** The transaction type the report measures; refunds net against their leg on this side. */
  side: TRANSACTION_TYPES;
  cellData: Map<string, Map<string, number>>;
  addCell: (args: { rowKey: string; columnKey: string; minor: number }) => void;
  /** Decimals of the base currency: the scale the cells' minor units are at. */
  decimals: number;
  /** Keeps only the matching parts of a split transaction. */
  legFilters: LegFilters;
}

interface PivotAssembleContext {
  cellData: Map<string, Map<string, number>>;
  categoryMap: Map<string, AccessibleCategoryInfo>;
  getRootCategoryId: (categoryId: string) => string;
}

/**
 * A pivot row dimension. `aggregate` fills `cellData` (base amounts, then refund netting);
 * `assembleRows` turns those cells into rows; `hydrate` optionally patches rows post-assembly
 * (payee names/logos). `buildInclude` adds any dimension-specific eager loads to the tx query.
 */
interface PivotDimensionStrategy {
  buildInclude(): Includeable[];
  aggregate(ctx: PivotAggregateContext): Promise<void>;
  assembleRows(ctx: PivotAssembleContext): PivotReportRowMinor[];
  hydrate?(ctx: { userId: number; rows: PivotReportRowMinor[] }): Promise<void>;
}

/**
 * Category / subcategory: split-aware, refund-netting amounts routed through the shared
 * category-allocation engine. `category` rolls each leg up to its root; `subcategory` keeps the
 * exact category and builds a 2-level parent/child tree at assembly time.
 */
const createCategoryStrategy = ({
  rowDimension,
}: {
  rowDimension: 'category' | 'subcategory';
}): PivotDimensionStrategy => ({
  buildInclude: () => [],
  aggregate: async (ctx) => {
    const resolveRowKey = (categoryId: string | null): string => {
      if (!categoryId) return UNCATEGORIZED_ID;
      return rowDimension === 'category' ? ctx.getRootCategoryId(categoryId) : categoryId;
    };

    const allocations = await computeCategoryAllocations({
      transactions: ctx.transactions,
      applyRefunds: true,
      decimals: ctx.decimals,
      refundSide: ctx.side,
      filters: ctx.legFilters,
    });

    for (const leg of allocations.base) {
      const bucketIndex = ctx.bucketIndexForTime(leg.time);
      if (bucketIndex === -1) continue;
      ctx.addCell({ rowKey: resolveRowKey(leg.categoryId), columnKey: ctx.columnKeys[bucketIndex]!, minor: leg.minor });
    }

    // No base leg in this row means nothing to net; skipping avoids a phantom negative row.
    for (const leg of allocations.refunds) {
      const rowKey = resolveRowKey(leg.categoryId);
      if (!ctx.cellData.has(rowKey)) continue;
      const bucketIndex = ctx.bucketIndexForTime(leg.time);
      if (bucketIndex === -1) continue;
      ctx.addCell({ rowKey, columnKey: ctx.columnKeys[bucketIndex]!, minor: leg.minor });
    }
  },
  assembleRows: (ctx) => {
    if (rowDimension === 'subcategory') {
      return assembleSubcategoryRows({
        cellData: ctx.cellData,
        categoryMap: ctx.categoryMap,
        getRootCategoryId: ctx.getRootCategoryId,
      });
    }
    return assembleFlatRows({
      cellData: ctx.cellData,
      resolveMeta: (rowKey) => resolveCategoryMeta({ categoryId: rowKey, categoryMap: ctx.categoryMap }),
    });
  },
});

/**
 * Payee: one row per payee (null payee → Unassigned). Refunds net against the payee of the pair's
 * leg on the measured side. Names/logos are hydrated in bulk after assembly (they live on the
 * Payees table).
 */
const createPayeeStrategy = (): PivotDimensionStrategy => ({
  buildInclude: () => [],
  aggregate: async (ctx) => {
    const matchedShares = await getMatchedShares({
      rows: ctx.transactions,
      filters: ctx.legFilters,
      decimals: ctx.decimals,
    });
    const contributedTxIds = new Set<string>();
    for (const tx of ctx.transactions) {
      const bucketIndex = ctx.bucketIndexForTime(new Date(tx.time));
      if (bucketIndex === -1) continue;
      const minor = matchedShares.get(tx.id)?.refMinor ?? tx.refAmount.toMinorUnits({ decimals: ctx.decimals });
      if (minor === 0) continue;
      contributedTxIds.add(tx.id);
      ctx.addCell({ rowKey: tx.payeeId ?? UNASSIGNED_ID, columnKey: ctx.columnKeys[bucketIndex]!, minor });
    }

    const refunds = await resolveWholeTxRefunds({
      transactions: ctx.transactions,
      side: ctx.side,
      decimals: ctx.decimals,
    });
    for (const refund of refunds) {
      if (!contributedTxIds.has(refund.transactionId)) continue;
      const refundBucket = ctx.bucketIndexForTime(refund.time);
      if (refundBucket === -1) continue;
      ctx.addCell({
        rowKey: refund.payeeId ?? UNASSIGNED_ID,
        columnKey: ctx.columnKeys[refundBucket]!,
        minor: -refund.refundMinor,
      });
    }
  },
  assembleRows: (ctx) =>
    assembleFlatRows({
      cellData: ctx.cellData,
      // The real name is patched in by `hydrate`; until then a placeholder keeps a row from ever
      // surfacing the raw payee id if the lookup can't resolve it.
      resolveMeta: (rowKey) =>
        rowKey === UNASSIGNED_ID
          ? { label: UNASSIGNED_LABEL, color: null }
          : { label: UNKNOWN_PAYEE_LABEL, color: null },
    }),
  hydrate: async ({ userId, rows }) => {
    const payeeIds = rows.filter((row) => row.id !== UNASSIGNED_ID).map((row) => row.id);
    if (payeeIds.length === 0) return;

    const payees = await Payees.findAll({
      where: { userId, id: { [Op.in]: payeeIds } },
      attributes: ['id', 'name', 'logoDomain', 'logoInitials', 'logoColor', 'logoIcon', 'logoImageId'],
      raw: true,
    });
    const payeeById = new Map<string, (typeof payees)[number]>(payees.map((payee) => [payee.id, payee]));

    for (const row of rows) {
      if (row.id === UNASSIGNED_ID) continue;
      const payee = payeeById.get(row.id);
      // A payee id with no matching row means the payee was deleted or belongs to another user;
      // fall back to an explicit label rather than leaking the raw uuid to the client.
      row.label = payee?.name ?? UNKNOWN_PAYEE_LABEL;
      Object.assign(row, serializeLogoFields({ entity: payee ?? EMPTY_LOGO_FIELDS }));
    }
  },
});

const rowKeysOf = ({ tagIds }: { tagIds: string[] }) => (tagIds.length ? tagIds : [UNTAGGED_ID]);

/**
 * Tag: every split-aware leg fans out into each of its own tags (double counting across tags is
 * expected); legs without tags land in the Untagged bucket. A refund nets against the tags of the
 * leg it reverses on the measured side.
 */
const createTagStrategy = (): PivotDimensionStrategy => {
  const tagMeta = new Map<string, { name: string; color: string }>();

  return {
    buildInclude: () => [],
    aggregate: async (ctx) => {
      const allocations = await computeCategoryAllocations({
        transactions: ctx.transactions,
        applyRefunds: true,
        decimals: ctx.decimals,
        refundSide: ctx.side,
        filters: ctx.legFilters,
        withTagIds: true,
      });

      for (const leg of allocations.base) {
        const bucketIndex = ctx.bucketIndexForTime(leg.time);
        if (bucketIndex === -1) continue;
        for (const rowKey of rowKeysOf(leg)) {
          ctx.addCell({ rowKey, columnKey: ctx.columnKeys[bucketIndex]!, minor: leg.minor });
        }
      }

      // No base leg in this row means nothing to net; skipping avoids a phantom negative row.
      for (const leg of allocations.refunds) {
        const bucketIndex = ctx.bucketIndexForTime(leg.time);
        if (bucketIndex === -1) continue;
        for (const rowKey of rowKeysOf(leg)) {
          if (!ctx.cellData.has(rowKey)) continue;
          ctx.addCell({ rowKey, columnKey: ctx.columnKeys[bucketIndex]!, minor: leg.minor });
        }
      }

      const tagIds = [...ctx.cellData.keys()].filter((rowKey) => rowKey !== UNTAGGED_ID);
      if (tagIds.length === 0) return;
      const tags = await Tags.findAll({ where: { id: { [Op.in]: tagIds } }, attributes: ['id', 'name', 'color'] });
      for (const tag of tags) tagMeta.set(tag.id, { name: tag.name, color: tag.color });
    },
    assembleRows: (ctx) =>
      assembleFlatRows({
        cellData: ctx.cellData,
        resolveMeta: (rowKey) => {
          if (rowKey === UNTAGGED_ID) return { label: UNTAGGED_LABEL, color: null };
          const meta = tagMeta.get(rowKey);
          return { label: meta?.name ?? rowKey, color: meta?.color ?? null };
        },
      }),
  };
};

export const getPivotStrategy = ({ rowDimension }: { rowDimension: PivotRowDimension }): PivotDimensionStrategy => {
  switch (rowDimension) {
    case 'category':
    case 'subcategory':
      return createCategoryStrategy({ rowDimension });
    case 'payee':
      return createPayeeStrategy();
    case 'tag':
      return createTagStrategy();
  }
};
