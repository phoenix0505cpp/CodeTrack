import express from 'express';
import crypto from 'node:crypto';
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

  router.get('/payment/config', (_req, res) => {
    const keyId = process.env.RAZORPAY_KEY_ID;
    if (!keyId) {
      res.status(503).json({
        configured: false,
        error: 'Razorpay is not configured'
      });
      return;
    }
    res.json({
      configured: true,
      keyId,
      name: process.env.RAZORPAY_DISPLAY_NAME || 'CodeTrack',
      currency: 'INR'
    });
  });

  router.post('/payment/order', async (req, res, next) => {
    try {
      const keyId = process.env.RAZORPAY_KEY_ID;
      const keySecret = process.env.RAZORPAY_KEY_SECRET;
      const amount = Number(req.body?.amount);
      const cups = Number(req.body?.cups);
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';

      if (!keyId || !keySecret) {
        res.status(503).json({ error: 'Razorpay is not configured on the server' });
        return;
      }
      if (!Number.isInteger(amount) || amount < 1 || amount > 50000) {
        res.status(400).json({ error: 'Invalid support amount' });
        return;
      }
      if (!Number.isInteger(cups) || cups < 1 || cups > 100) {
        res.status(400).json({ error: 'Invalid coffee quantity' });
        return;
      }

      const receipt = `ct_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const razorpayRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: amount * 100,
          currency: 'INR',
          receipt,
          notes: {
            cups: String(cups),
            supporterNote: note
          }
        })
      });

      const order = await razorpayRes.json().catch(() => ({}));
      if (!razorpayRes.ok) {
        res.status(502).json({ error: order.error?.description || 'Unable to create Razorpay order' });
        return;
      }
      res.status(201).json({ orderId: order.id, amount: order.amount, currency: order.currency });
    } catch (err) {
      next(err);
    }
  });

  router.post('/payment/verify', (req, res) => {
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};

    if (!keySecret) {
      res.status(503).json({ error: 'Razorpay is not configured on the server' });
      return;
    }
    if (typeof orderId !== 'string' || typeof paymentId !== 'string' || typeof signature !== 'string') {
      res.status(400).json({ error: 'Missing Razorpay payment details' });
      return;
    }

    const expected = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    const signatureBuffer = Buffer.from(signature, 'utf8');
    const expectedBuffer = Buffer.from(expected, 'utf8');
    const valid = signatureBuffer.length === expectedBuffer.length &&
      crypto.timingSafeEqual(signatureBuffer, expectedBuffer);

    if (!valid) {
      res.status(400).json({ verified: false, error: 'Payment signature verification failed' });
      return;
    }
    res.json({ verified: true, paymentId });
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
