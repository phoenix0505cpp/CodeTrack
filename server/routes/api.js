import express from 'express';
import { getAllContests } from '../services/contests.js';
import { getAggregatedProfiles } from '../services/profiles.js';

export function createApiRouter({
  store,
  fetchContests = getAllContests,
  fetchProfiles = getAggregatedProfiles
}) {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  router.get('/contests', async (req, res, next) => {
    try {
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const platformFilter = req.query.platform ? String(req.query.platform).toLowerCase() : 'all';
      const statusFilter = req.query.status ? String(req.query.status).toLowerCase() : 'all';

      const data = await fetchContests({ forceRefresh });
      let contests = data.contests;

      if (platformFilter !== 'all') {
        const allowed = new Set(platformFilter.split(',').map((s) => s.trim()));
        contests = contests.filter((c) => allowed.has(c.platform));
      }

      if (statusFilter === 'live' || statusFilter === 'upcoming') {
        contests = contests.filter((c) => c.status === statusFilter);
      }

      res.json({
        contests,
        meta: data.meta
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/profiles', async (req, res, next) => {
    try {
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const handles = {
        codeforces: typeof req.query.codeforces === 'string' ? req.query.codeforces : '',
        leetcode: typeof req.query.leetcode === 'string' ? req.query.leetcode : '',
        codechef: typeof req.query.codechef === 'string' ? req.query.codechef : '',
        atcoder: typeof req.query.atcoder === 'string' ? req.query.atcoder : ''
      };
      const result = await fetchProfiles(handles, { forceRefresh });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/profiles', async (req, res, next) => {
    try {
      const handles = req.body?.handles || {};
      const forceRefresh = Boolean(req.body?.refresh);
      const persist = Boolean(req.body?.saveHandles);

      if (persist) {
        await store.saveHandles(handles);
      }

      const result = await fetchProfiles(handles, { forceRefresh });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/handles', async (_req, res, next) => {
    try {
      const handles = await store.getHandles();
      res.json({ handles });
    } catch (err) {
      next(err);
    }
  });

  router.put('/handles', async (req, res, next) => {
    try {
      const handles = await store.saveHandles(req.body?.handles || req.body || {});
      res.json({ handles });
    } catch (err) {
      next(err);
    }
  });

  router.get('/bookmarks', async (_req, res, next) => {
    try {
      const { contests, problems } = await store.getAll();
      res.json({ contests, problems });
    } catch (err) {
      next(err);
    }
  });

  router.post('/bookmarks/contests', async (req, res, next) => {
    try {
      const result = await store.bookmarkContest(req.body);
      res.status(result.created ? 201 : 200).json(result);
    } catch (err) {
      if (err.message.includes('requires')) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.delete('/bookmarks/contests/:id', async (req, res, next) => {
    try {
      const removed = await store.removeBookmarkedContest(req.params.id);
      if (!removed) {
        res.status(404).json({ error: 'Bookmarked contest not found' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/bookmarks/problems', async (req, res, next) => {
    try {
      const problem = await store.addProblem(req.body);
      res.status(201).json({ item: problem });
    } catch (err) {
      if (err.message.includes('required')) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.patch('/bookmarks/problems/:id', async (req, res, next) => {
    try {
      const updated = await store.updateProblem(req.params.id, req.body || {});
      if (!updated) {
        res.status(404).json({ error: 'Saved problem not found' });
        return;
      }
      res.json({ item: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/bookmarks/problems/:id', async (req, res, next) => {
    try {
      const removed = await store.removeProblem(req.params.id);
      if (!removed) {
        res.status(404).json({ error: 'Saved problem not found' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
