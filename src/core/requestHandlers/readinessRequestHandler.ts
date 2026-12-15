import type { Request, Response } from 'express';
import { HTTP_STATUS_SERVICE_UNAVAILABLE } from '@/constants';
import { checkDatabaseConnection } from '@/core/services/data';
import { logger } from '@/core/services/logger';
import { isStartupComplete } from '@/core/services/startup';

export async function readinessRequestHandler(_: Request, res: Response) {
  if (!isStartupComplete()) {
    res.status(HTTP_STATUS_SERVICE_UNAVAILABLE).send('Homer is starting');
    return;
  }
  try {
    await checkDatabaseConnection();
    res.send('ready');
  } catch (error) {
    res
      .status(HTTP_STATUS_SERVICE_UNAVAILABLE)
      .send('Database connection failed');
    logger.error(error, 'Database connection failed during readiness check');
  }
}
