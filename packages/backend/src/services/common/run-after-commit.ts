import { namespace } from '@models/connection';
import type { Transaction } from 'sequelize';

type AmbientTransaction = Transaction & { finished?: 'commit' | 'rollback'; parent?: AmbientTransaction };

const deferToCommit = ({ tx, fn }: { tx: AmbientTransaction; fn: () => unknown }): void => {
  // Chain through savepoint parents so a rolled-back savepoint never forwards `fn`,
  // while a released savepoint still waits for the root transaction to commit.
  if (tx.parent && !tx.parent.finished) {
    tx.afterCommit(() => {
      deferToCommit({ tx: tx.parent!, fn });
    });
    return;
  }
  tx.afterCommit(async () => {
    await fn();
  });
};

/**
 * Runs `fn` once the ambient CLS root transaction commits, or right away when none is
 * active. A rolled-back transaction or savepoint never runs it.
 *
 * ponytail: Sequelize 6 also fires afterCommit hooks when COMMIT itself fails (it sets
 * `finished = 'commit'` in a `finally`), and nothing on the transaction tells the two apart.
 */
export const runAfterCommit = async ({ fn }: { fn: () => unknown }): Promise<void> => {
  // `finished` and `parent` aren't on the public Transaction type; `withTransaction` reads `finished` the same way.
  const transaction = namespace.get('transaction') as AmbientTransaction | undefined;
  if (transaction && !transaction.finished) {
    deferToCommit({ tx: transaction, fn });
    return;
  }
  await fn();
};
