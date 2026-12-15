import type { NextFunction, Request, Response } from 'express';
import { HTTP_STATUS_SERVICE_UNAVAILABLE } from '@/constants';
import { isStartupComplete } from '@/core/services/startup';

/** Slack, GitLab and GitHub get a clear refusal, not an answer from a Homer that is not ready. */
export function startupMiddleware(
  _: Request,
  res: Response,
  next: NextFunction,
): void {
  if (isStartupComplete()) {
    next();
    return;
  }
  res.status(HTTP_STATUS_SERVICE_UNAVAILABLE).send('Homer is starting');
}
