import { createController } from '@controllers/helpers/controller-factory';
import { streamToResponse } from '@controllers/helpers/stream-to-response';
import {
  STORED_BACKUP_ID_PATTERN,
  getStoredBackupFile,
  listStoredBackups,
  previewStoredBackupRestore,
  restoreStoredBackup,
} from '@services/backup';
import { z } from 'zod';

const storedBackupParams = z.object({ id: z.string().regex(STORED_BACKUP_ID_PATTERN) });

export const listStoredBackupsController = createController(z.object({}), async ({ user }) => ({
  data: await listStoredBackups({ userId: user.id }),
}));

export const downloadStoredBackupController = createController(
  z.object({ params: storedBackupParams }),
  async ({ user, params, res }) => {
    const { backup, stream } = await getStoredBackupFile({ userId: user.id, id: params.id });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', String(backup.sizeBytes));
    res.setHeader('Content-Disposition', `attachment; filename="backup-${backup.id}.zip"`);

    await streamToResponse({
      res,
      stream,
      failure: {
        message: 'Stored backup download stream failed',
        code: 'STORED_BACKUP_DOWNLOAD_STREAM_FAILED',
        context: { backupId: params.id },
      },
    });
  },
);

export const previewStoredBackupRestoreController = createController(
  z.object({ params: storedBackupParams }),
  async ({ user, params }) => ({ data: await previewStoredBackupRestore({ userId: user.id, id: params.id }) }),
);

export const restoreStoredBackupController = createController(
  z.object({
    params: storedBackupParams,
    body: z.object({ acknowledgeSharing: z.boolean().optional() }).optional(),
  }),
  async ({ user, params, body }) => {
    const jobId = await restoreStoredBackup({
      userId: user.id,
      id: params.id,
      acknowledgeSharing: body?.acknowledgeSharing,
    });
    return { data: { jobId } };
  },
);
