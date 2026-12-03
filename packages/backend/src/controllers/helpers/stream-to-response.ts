import { logger } from '@js/utils/logger';
import type { Response } from 'express';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** Pipe a file to the response after the caller has set its headers. */
export const streamToResponse = async ({
  res,
  stream,
  failure,
}: {
  res: Response;
  stream: Readable;
  /** Logged when the stream dies mid-transfer, for a reason other than the client leaving. */
  failure: { message: string; code: string; context: Record<string, unknown> };
}): Promise<void> => {
  // Commits the headers, so the controller factory sees `res.headersSent` and leaves
  // the streamed body alone even if the source stream dies mid-transfer.
  res.flushHeaders();

  await pipeline(stream, res).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ERR_STREAM_PREMATURE_CLOSE') return;
    logger.error({ message: failure.message, error }, { code: failure.code, ...failure.context });
    res.destroy();
  });
};
