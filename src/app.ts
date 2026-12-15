import type { Request, Response } from 'express';
import express from 'express';
import helmet from 'helmet';
import { CONFIG } from '@/config';
import { errorMiddleware } from '@/core/middlewares/errorMiddleware';
import { securityMiddleware } from '@/core/middlewares/securityMiddleware';
import { startupMiddleware } from '@/core/middlewares/startupMiddleware';
import { healthCheckRequestHandler } from '@/core/requestHandlers/healthCheckRequestHandler';
import { readinessRequestHandler } from '@/core/requestHandlers/readinessRequestHandler';
import { router } from './router';

const app = express();

const verify = (req: Request, res: Response, buffer: Buffer) => {
  (req as any).rawBody = buffer;
};

app.use(helmet({ contentSecurityPolicy: false }));
app.use(
  express.json({
    limit: CONFIG.requestBodySizeLimit,
    verify,
  }),
);
app.use(
  express.urlencoded({
    extended: true,
    limit: CONFIG.requestBodySizeLimit,
    verify,
  }),
);
app.get('/api/monitoring/healthcheck', healthCheckRequestHandler);
app.get('/api/monitoring/readiness', readinessRequestHandler);

app.use(startupMiddleware);
app.use(securityMiddleware);
app.use(CONFIG.apiBasePath, router);
app.use(errorMiddleware);

export { app };
