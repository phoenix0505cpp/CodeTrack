import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BookmarksStore } from './store/bookmarksStore.js';
import { createApiRouter } from './routes/api.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp({
  store = new BookmarksStore(),
  fetchContests,
  fetchProfiles
} = {}) {
  const app = express();

  app.use(express.json({ limit: '1mb' }));

  app.use('/api', createApiRouter({ store, fetchContests, fetchProfiles }));

  const publicDir = path.resolve(__dirname, '..', 'public');
  app.use(express.static(publicDir));

  // SPA fallback for non-API GET routes
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      res.status(404).json({ error: 'API endpoint not found' });
      return;
    }
    res.sendFile(path.join(publicDir, 'index.html'), (err) => {
      if (err) next(err);
    });
  });

  // Central error handler
  app.use((err, _req, res, _next) => {
    console.error('[Server Error]', err);
    res.status(err.status || 500).json({
      error: err.message || 'Internal server error'
    });
  });

  return app;
}
