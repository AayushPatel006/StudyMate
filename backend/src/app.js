import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import routes from './routes/index.js';
import { errorHandler, notFoundHandler, sanitizeBody } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Behind a hosting proxy (Render etc.) so express-rate-limit sees real client IPs.
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env.clientOrigin.split(',').map((s) => s.trim()), credentials: false }));
  app.use(express.json({ limit: '100kb' }));
  app.use(sanitizeBody);
  if (!env.isTest) app.use(morgan('dev'));

  // Single-service deployment: serve the built React app (frontend/dist) when it exists.
  const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/dist');
  const serveClient = !env.isTest && fs.existsSync(path.join(clientDist, 'index.html'));
  if (serveClient) app.use(express.static(clientDist));
  else app.get('/', (_req, res) => res.json({ name: 'StudyMate API', docs: '/api/health' }));
  app.use('/api', routes);
  // SPA fallback: client-side routes (e.g. /planner) load index.html.
  if (serveClient) app.get(/^\/(?!api(\/|$)).*/, (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
