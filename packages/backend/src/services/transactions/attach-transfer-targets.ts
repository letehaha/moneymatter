import { TRANSFER_TARGET_KINDS, type TransactionTransferTarget } from '@bt/shared/types';
import PortfolioTransfers from '@models/investments/portfolio-transfers.model';
import Portfolios from '@models/investments/portfolios.model';
import VentureDeals from '@models/venture/venture-deals.model';
import VentureEventLinks from '@models/venture/venture-event-links.model';
import VentureEvents from '@models/venture/venture-events.model';
import { EMPTY_LOGO_FIELDS, serializeLogoFields } from '@root/serializers/logo-fields.serializer';
import { Op } from 'sequelize';

/** Sets `transferTarget` on every row; only the caller's own portfolios and deals are named. */
export const attachTransferTargets = async <T extends { id: string }>({
  transactions,
  userId,
}: {
  transactions: T[];
  userId: number;
}): Promise<void> => {
  if (!transactions.length) return;
  const transactionIds = transactions.map((tx) => tx.id);

  const [portfolioTransfers, ventureLinks] = await Promise.all([
    PortfolioTransfers.findAll({
      where: { transactionId: { [Op.in]: transactionIds }, userId },
      include: [
        { model: Portfolios, as: 'fromPortfolio', paranoid: false },
        { model: Portfolios, as: 'toPortfolio', paranoid: false },
      ],
    }),
    VentureEventLinks.findAll({
      where: { transactionId: { [Op.in]: transactionIds } },
      include: [
        {
          model: VentureEvents,
          as: 'event',
          where: { userId },
          include: [{ model: VentureDeals, as: 'deal' }],
        },
      ],
    }),
  ]);

  const targets = new Map<string, TransactionTransferTarget>();
  for (const transfer of portfolioTransfers) {
    const portfolioId = transfer.toPortfolioId ?? transfer.fromPortfolioId;
    if (!transfer.transactionId || !portfolioId) continue;
    const portfolio = transfer.toPortfolioId ? transfer.toPortfolio : transfer.fromPortfolio;
    targets.set(transfer.transactionId, {
      kind: TRANSFER_TARGET_KINDS.portfolio,
      id: portfolioId,
      name: portfolio?.name ?? '',
      isDeleted: portfolio == null || portfolio.deletedAt != null,
      ...serializeLogoFields({ entity: portfolio ?? EMPTY_LOGO_FIELDS }),
    });
  }
  for (const link of ventureLinks) {
    const deal = link.event?.deal;
    if (!deal) continue;
    targets.set(link.transactionId, {
      kind: TRANSFER_TARGET_KINDS.venture,
      id: deal.id,
      name: deal.name,
      isDeleted: false,
      ...serializeLogoFields({ entity: deal }),
    });
  }

  for (const tx of transactions) {
    Object.assign(tx, { transferTarget: targets.get(tx.id) ?? null });
  }
};
