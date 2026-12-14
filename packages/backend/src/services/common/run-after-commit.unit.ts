import { describe, expect, it, jest } from '@jest/globals';
import { namespace } from '@models/connection';

import { runAfterCommit } from './run-after-commit';

interface FakeTx {
  finished?: 'commit' | 'rollback';
  parent?: FakeTx;
  hooks: Array<() => unknown>;
  afterCommit: (fn: () => unknown) => void;
  commit: () => Promise<void>;
  rollback: () => void;
}

const createFakeTx = ({ parent }: { parent?: FakeTx } = {}): FakeTx => {
  const tx: FakeTx = {
    parent,
    hooks: [],
    afterCommit(fn) {
      this.hooks.push(fn);
    },
    async commit() {
      this.finished = 'commit';
      for (const hook of this.hooks) await hook();
    },
    rollback() {
      this.finished = 'rollback';
    },
  };
  return tx;
};

describe('runAfterCommit', () => {
  it('runs immediately when no ambient transaction is active or the transaction is finished', async () => {
    const fn = jest.fn();
    await runAfterCommit({ fn });
    expect(fn).toHaveBeenCalledTimes(1);

    const finishedTx = createFakeTx();
    finishedTx.finished = 'commit';
    await namespace.runPromise(async () => {
      namespace.set('transaction', finishedTx);
      await runAfterCommit({ fn });
    });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('defers execution until the root transaction commits and skips on rollback', async () => {
    const onCommit = jest.fn();
    const rootTx = createFakeTx();

    await namespace.runPromise(async () => {
      namespace.set('transaction', rootTx);
      await runAfterCommit({ fn: onCommit });
    });
    expect(onCommit).not.toHaveBeenCalled();

    await rootTx.commit();
    expect(onCommit).toHaveBeenCalledTimes(1);

    const onRollback = jest.fn();
    const rolledBackTx = createFakeTx();
    await namespace.runPromise(async () => {
      namespace.set('transaction', rolledBackTx);
      await runAfterCommit({ fn: onRollback });
    });
    rolledBackTx.rollback();
    expect(onRollback).not.toHaveBeenCalled();
  });

  it('waits for the root transaction when a savepoint releases, and never fires when a savepoint rolls back', async () => {
    const rootTx = createFakeTx();
    const releasedSavepoint = createFakeTx({ parent: rootTx });
    const rolledBackSavepoint = createFakeTx({ parent: rootTx });
    const releasedFn = jest.fn();
    const rolledBackFn = jest.fn();

    await namespace.runPromise(async () => {
      namespace.set('transaction', releasedSavepoint);
      await runAfterCommit({ fn: releasedFn });
    });
    await namespace.runPromise(async () => {
      namespace.set('transaction', rolledBackSavepoint);
      await runAfterCommit({ fn: rolledBackFn });
    });

    await releasedSavepoint.commit();
    rolledBackSavepoint.rollback();
    expect(releasedFn).not.toHaveBeenCalled();
    expect(rolledBackFn).not.toHaveBeenCalled();

    await rootTx.commit();
    expect(releasedFn).toHaveBeenCalledTimes(1);
    expect(rolledBackFn).not.toHaveBeenCalled();
  });
});
