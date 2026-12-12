import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';

import { TtlCache } from '../server/cache.js';
import { parseAtCoderContestsHtml } from '../server/services/contests.js';
import { parseCodeChefProfileHtml } from '../server/services/profiles.js';
import { BookmarksStore } from '../server/store/bookmarksStore.js';
import { createApp } from '../server/app.js';

test('TtlCache caches values and falls back to stale data on error', async () => {
  const cache = new TtlCache(50);
  let calls = 0;

  const first = await cache.getOrFetch('k', 50, async () => {
    calls += 1;
    return { val: 42 };
  });
  assert.equal(first.cached, false);
  assert.equal(first.data.val, 42);

  const second = await cache.getOrFetch('k', 50, async () => {
    calls += 1;
    return { val: 99 };
  });
  assert.equal(second.cached, true);
  assert.equal(calls, 1);

  await new Promise((r) => setTimeout(r, 70));

  const staleFallback = await cache.getOrFetch('k', 50, async () => {
    throw new Error('upstream down');
  });
  assert.equal(staleFallback.stale, true);
  assert.equal(staleFallback.data.val, 42);
  assert.match(staleFallback.error, /upstream down/);
});

test('parseAtCoderContestsHtml extracts upcoming AtCoder contests', () => {
  const futureYear = new Date().getUTCFullYear() + 1;
  const html = `
    <div id="contest-table-upcoming">
      <table><tbody>
        <tr>
          <td><time class="fixtime-full">${futureYear}-05-10 21:00:00+0900</time></td>
          <td><a href="/contests/abc999">AtCoder Beginner Contest 999</a></td>
          <td>01:40</td>
          <td> ~ 1999</td>
        </tr>
      </tbody></table>
    </div>
  `;

  const parsed = parseAtCoderContestsHtml(html);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, 'atcoder-abc999');
  assert.equal(parsed[0].platform, 'atcoder');
  assert.equal(parsed[0].name, 'AtCoder Beginner Contest 999');
  assert.equal(parsed[0].durationSeconds, 6000);
  assert.equal(parsed[0].status, 'upcoming');
});

test('parseCodeChefProfileHtml extracts rating, peak, solved count, and history', () => {
  const html = `
    <html>
      <body>
        <div class="rating-number">2145</div>
        <div class="rating-star"><span>&#9733;</span><span>&#9733;</span><span>&#9733;</span><span>&#9733;</span><span>&#9733;</span></div>
        <small>Highest Rating 2210</small>
        <section>Total Problems Solved: 318</section>
        <script>
          var all_rating = [{"code":"START120","getyear":"2025","getmonth":"02","getday":"14","rating":"2145","rank":"42","name":"Starters 120"}];
        </script>
      </body>
    </html>
  `;

  const profile = parseCodeChefProfileHtml(html, 'sample_user');
  assert.equal(profile.platform, 'codechef');
  assert.equal(profile.currentRating, 2145);
  assert.equal(profile.peakRating, 2210);
  assert.equal(profile.rankTitle, '5★');
  assert.equal(profile.problemsSolved, 318);
  assert.equal(profile.ratingHistory.length, 1);
  assert.equal(profile.ratingHistory[0].contestName, 'Starters 120');
  assert.equal(profile.ratingHistory[0].date, '2025-02-14');
});

test('BookmarksStore persists contests, problems, and handles', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'codetrack-store-'));
  const store = new BookmarksStore(path.join(tmpDir, 'store.json'));

  try {
    const handles = await store.saveHandles({ codeforces: ' tourist ', leetcode: 'neal_wu' });
    assert.equal(handles.codeforces, 'tourist');
    assert.equal(handles.leetcode, 'neal_wu');

    const contestRes = await store.bookmarkContest({
      id: 'cf-1',
      platform: 'codeforces',
      name: 'Codeforces Round 1000',
      url: 'https://codeforces.com/contest/1000',
      durationSeconds: 7200
    });
    assert.equal(contestRes.created, true);

    const prob = await store.addProblem({
      title: 'Two Sum',
      platform: 'leetcode',
      url: 'https://leetcode.com/problems/two-sum/',
      difficulty: 'Easy',
      tags: 'array, hashmap',
      status: 'todo'
    });
    assert.equal(prob.tags.length, 2);

    const updated = await store.updateProblem(prob.id, { status: 'solved', notes: 'O(n) map' });
    assert.equal(updated.status, 'solved');
    assert.equal(updated.notes, 'O(n) map');

    const all = await store.getAll();
    assert.equal(all.contests.length, 1);
    assert.equal(all.problems.length, 1);

    assert.equal(await store.removeProblem(prob.id), true);
    assert.equal(await store.removeBookmarkedContest('cf-1'), true);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('Express API routes handle contests, profiles, and bookmarks', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'codetrack-api-'));
  const store = new BookmarksStore(path.join(tmpDir, 'store.json'));

  const app = createApp({
    store,
    fetchContests: async () => ({
      contests: [
        {
          id: 'codeforces-999',
          platform: 'codeforces',
          name: 'CF Round 999',
          url: 'https://codeforces.com/contest/999',
          startTime: new Date(Date.now() + 3600_000).toISOString(),
          endTime: new Date(Date.now() + 10800_000).toISOString(),
          startTimeMs: Date.now() + 3600_000,
          endTimeMs: Date.now() + 10800_000,
          durationSeconds: 7200,
          status: 'upcoming'
        }
      ],
      meta: { fetchedAt: new Date().toISOString(), platforms: { codeforces: { status: 'ok', count: 1 } } }
    }),
    fetchProfiles: async (handles) => ({
      summary: { totalProblemsSolved: 100, connectedCount: handles.codeforces ? 1 : 0 },
      profiles: handles.codeforces ? { codeforces: { handle: handles.codeforces, currentRating: 1800 } } : {},
      errors: {}
    })
  });

  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);

    const previousKeyId = process.env.RAZORPAY_KEY_ID;
    const previousKeySecret = process.env.RAZORPAY_KEY_SECRET;
    process.env.RAZORPAY_KEY_ID = 'rzp_test_code_track';
    process.env.RAZORPAY_KEY_SECRET = 'test_secret';
    try {
      const paymentConfig = await fetch(`${baseUrl}/api/payment/config`).then((r) => r.json());
      assert.equal(paymentConfig.configured, true);
      assert.equal(paymentConfig.keyId, 'rzp_test_code_track');
      assert.equal(paymentConfig.currency, 'INR');

      const orderId = 'order_test_123';
      const paymentId = 'pay_test_123';
      const signature = crypto
        .createHmac('sha256', 'test_secret')
        .update(`${orderId}|${paymentId}`)
        .digest('hex');
      const verification = await fetch(`${baseUrl}/api/payment/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          razorpay_order_id: orderId,
          razorpay_payment_id: paymentId,
          razorpay_signature: signature
        })
      }).then((r) => r.json());
      assert.equal(verification.verified, true);
      assert.equal(verification.paymentId, paymentId);
    } finally {
      if (previousKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
      else process.env.RAZORPAY_KEY_ID = previousKeyId;
      if (previousKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
      else process.env.RAZORPAY_KEY_SECRET = previousKeySecret;
    }

    const contests = await fetch(`${baseUrl}/api/contests?platform=codeforces`).then((r) => r.json());
    assert.equal(contests.contests.length, 1);
    assert.equal(contests.contests[0].id, 'codeforces-999');

    const profileRes = await fetch(`${baseUrl}/api/profiles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handles: { codeforces: 'tourist' }, saveHandles: true })
    }).then((r) => r.json());
    assert.equal(profileRes.summary.totalProblemsSolved, 100);

    const probCreate = await fetch(`${baseUrl}/api/bookmarks/problems`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Binary Search', platform: 'leetcode', status: 'todo' })
    });
    assert.equal(probCreate.status, 201);
    const createdBody = await probCreate.json();

    const bookmarks = await fetch(`${baseUrl}/api/bookmarks`).then((r) => r.json());
    assert.equal(bookmarks.problems.length, 1);
    assert.equal(bookmarks.problems[0].id, createdBody.item.id);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(tmpDir, { recursive: true, force: true });
  }
});
