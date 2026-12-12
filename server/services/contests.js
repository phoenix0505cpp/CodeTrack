import { TtlCache } from '../cache.js';
import { fetchJson, fetchText } from './http.js';

const CONTEST_TTL_MS = 5 * 60 * 1000;
const contestCache = new TtlCache(CONTEST_TTL_MS);

function decodeHtmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeContest({
  id,
  platform,
  name,
  url,
  startTimeMs,
  durationSeconds,
  rated = null
}) {
  const endTimeMs = startTimeMs + durationSeconds * 1000;
  const now = Date.now();
  const status = startTimeMs <= now && endTimeMs > now ? 'live' : 'upcoming';

  return {
    id,
    platform,
    name: name.trim(),
    url,
    startTime: new Date(startTimeMs).toISOString(),
    endTime: new Date(endTimeMs).toISOString(),
    startTimeMs,
    endTimeMs,
    durationSeconds,
    status,
    rated
  };
}

export async function fetchCodeforcesContests() {
  const payload = await fetchJson('https://codeforces.com/api/contest.list?gym=false');
  if (payload.status !== 'OK' || !Array.isArray(payload.result)) {
    throw new Error(payload.comment || 'Unexpected Codeforces response');
  }

  const now = Date.now();
  return payload.result
    .filter((c) => c.phase === 'BEFORE' || c.phase === 'CODING')
    .map((c) =>
      normalizeContest({
        id: `codeforces-${c.id}`,
        platform: 'codeforces',
        name: c.name,
        url: `https://codeforces.com/contest/${c.id}`,
        startTimeMs: c.startTimeSeconds * 1000,
        durationSeconds: c.durationSeconds,
        rated: true
      })
    )
    .filter((c) => c.endTimeMs > now);
}

export async function fetchLeetCodeContests() {
  const query = `
    query getContests {
      topTwoContests {
        title
        titleSlug
        startTime
        duration
      }
      allContests {
        title
        titleSlug
        startTime
        duration
      }
    }
  `;

  const payload = await fetchJson('https://leetcode.com/graphql', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Referer: 'https://leetcode.com/contest/',
      Origin: 'https://leetcode.com'
    },
    body: JSON.stringify({ query })
  });

  const data = payload?.data || {};
  const rawList = Array.isArray(data.allContests) && data.allContests.length > 0
    ? data.allContests
    : Array.isArray(data.topTwoContests)
      ? data.topTwoContests
      : null;

  if (!rawList) {
    throw new Error('Unexpected LeetCode GraphQL response');
  }

  const now = Date.now();
  const seen = new Set();
  const contests = [];

  for (const c of rawList) {
    if (!c.titleSlug || seen.has(c.titleSlug)) continue;
    const startTimeMs = Number(c.startTime) * 1000;
    const durationSeconds = Number(c.duration);
    const endTimeMs = startTimeMs + durationSeconds * 1000;
    if (endTimeMs <= now) continue;

    seen.add(c.titleSlug);
    contests.push(
      normalizeContest({
        id: `leetcode-${c.titleSlug}`,
        platform: 'leetcode',
        name: c.title,
        url: `https://leetcode.com/contest/${c.titleSlug}`,
        startTimeMs,
        durationSeconds,
        rated: true
      })
    );
  }

  return contests;
}

export async function fetchCodeChefContests() {
  const payload = await fetchJson(
    'https://www.codechef.com/api/list/contests/all?sort_by=START&sorting_order=asc&offset=0&mode=all'
  );

  if (payload.status !== 'success') {
    throw new Error(payload.message || 'Unexpected CodeChef response');
  }

  const present = Array.isArray(payload.present_contests) ? payload.present_contests : [];
  const future = Array.isArray(payload.future_contests) ? payload.future_contests : [];
  const now = Date.now();
  const seen = new Set();
  const contests = [];

  for (const c of [...present, ...future]) {
    const code = c.contest_code;
    if (!code || seen.has(code)) continue;
    seen.add(code);

    const startTimeMs = Date.parse(c.contest_start_date_iso);
    const endTimeMs = Date.parse(c.contest_end_date_iso);
    if (!Number.isFinite(startTimeMs) || !Number.isFinite(endTimeMs) || endTimeMs <= now) {
      continue;
    }

    const durationSeconds = Math.max(60, Math.round((endTimeMs - startTimeMs) / 1000));
    contests.push(
      normalizeContest({
        id: `codechef-${code}`,
        platform: 'codechef',
        name: c.contest_name || code,
        url: `https://www.codechef.com/${encodeURIComponent(code)}`,
        startTimeMs,
        durationSeconds,
        rated: c.is_rated ?? null
      })
    );
  }

  return contests;
}

export function parseAtCoderContestsHtml(html) {
  const contests = [];
  const seen = new Set();
  const sectionIds = ['contest-table-action', 'contest-table-upcoming'];

  for (const sectionId of sectionIds) {
    const sectionRegex = new RegExp(
      `id=["']${sectionId}["'][\\s\\S]*?<tbody>([\\s\\S]*?)<\\/tbody>`,
      'i'
    );
    const sectionMatch = html.match(sectionRegex);
    if (!sectionMatch) continue;

    const tbody = sectionMatch[1];
    const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch;

    while ((rowMatch = rowRegex.exec(tbody)) !== null) {
      const row = rowMatch[1];
      const timeMatch = row.match(/<time[^>]*>([^<]+)<\/time>/i);
      const linkMatch = row.match(/<a\s+href=["']\/contests\/([^"'/?#]+)["'][^>]*>([\s\S]*?)<\/a>/i);
      const tdMatches = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)];

      if (!timeMatch || !linkMatch || tdMatches.length < 3) continue;

      const rawTime = timeMatch[1].trim().replace(' ', 'T');
      const startTimeMs = Date.parse(rawTime);
      const slug = linkMatch[1].trim();
      const name = decodeHtmlEntities(linkMatch[2].replace(/<[^>]+>/g, ''));

      const durationText = decodeHtmlEntities(tdMatches[2][1].replace(/<[^>]+>/g, ''));
      const durMatch = durationText.match(/(\d+):(\d+)/);
      if (!Number.isFinite(startTimeMs) || !durMatch || seen.has(slug)) continue;

      const hours = Number(durMatch[1]);
      const minutes = Number(durMatch[2]);
      const durationSeconds = (hours * 60 + minutes) * 60;
      const ratedText = tdMatches[3]
        ? decodeHtmlEntities(tdMatches[3][1].replace(/<[^>]+>/g, ''))
        : '';

      if (startTimeMs + durationSeconds * 1000 <= Date.now()) continue;

      seen.add(slug);
      contests.push(
        normalizeContest({
          id: `atcoder-${slug}`,
          platform: 'atcoder',
          name,
          url: `https://atcoder.jp/contests/${slug}`,
          startTimeMs,
          durationSeconds,
          rated: ratedText && ratedText !== '-' ? ratedText : false
        })
      );
    }
  }

  return contests;
}

export async function fetchAtCoderContests() {
  try {
    const html = await fetchText('https://atcoder.jp/contests/?lang=en');
    const parsed = parseAtCoderContestsHtml(html);
    if (parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Fallback to kenkoooo contests feed below
  }

  const list = await fetchJson('https://kenkoooo.com/atcoder/resources/contests.json');
  if (!Array.isArray(list)) {
    throw new Error('Unexpected AtCoder fallback response');
  }

  const now = Date.now();
  return list
    .map((c) => {
      const startTimeMs = Number(c.start_epoch_second) * 1000;
      const durationSeconds = Number(c.duration_second);
      return normalizeContest({
        id: `atcoder-${c.id}`,
        platform: 'atcoder',
        name: c.title,
        url: `https://atcoder.jp/contests/${c.id}`,
        startTimeMs,
        durationSeconds,
        rated: c.rate_change && c.rate_change !== '-' ? c.rate_change : false
      });
    })
    .filter((c) => c.endTimeMs > now);
}

const PLATFORM_FETCHERS = {
  codeforces: fetchCodeforcesContests,
  leetcode: fetchLeetCodeContests,
  codechef: fetchCodeChefContests,
  atcoder: fetchAtCoderContests
};

export async function getAllContests({ forceRefresh = false } = {}) {
  const entries = Object.entries(PLATFORM_FETCHERS);
  const results = await Promise.allSettled(
    entries.map(([platform, fetcher]) =>
      contestCache.getOrFetch(`contests:${platform}`, CONTEST_TTL_MS, fetcher, { forceRefresh })
    )
  );

  const contests = [];
  const platforms = {};

  results.forEach((result, index) => {
    const [platform] = entries[index];
    if (result.status === 'fulfilled') {
      const { data, cached, stale, error } = result.value;
      const now = Date.now();
      // Re-evaluate live/upcoming status dynamically against current time
      const freshStatusData = data
        .filter((c) => c.endTimeMs > now)
        .map((c) => ({
          ...c,
          status: c.startTimeMs <= now && c.endTimeMs > now ? 'live' : 'upcoming'
        }));

      contests.push(...freshStatusData);
      platforms[platform] = {
        status: stale ? 'stale' : 'ok',
        count: freshStatusData.length,
        cached,
        ...(error ? { warning: error } : {})
      };
    } else {
      platforms[platform] = {
        status: 'error',
        count: 0,
        cached: false,
        error: result.reason?.message || 'Failed to fetch contests'
      };
    }
  });

  // Sort live contests first (by endTimeMs ascending), then upcoming (by startTimeMs ascending)
  contests.sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'live' ? -1 : 1;
    }
    if (a.status === 'live') {
      return a.endTimeMs - b.endTimeMs;
    }
    return a.startTimeMs - b.startTimeMs;
  });

  return {
    contests,
    meta: {
      fetchedAt: new Date().toISOString(),
      ttlMs: CONTEST_TTL_MS,
      platforms
    }
  };
}
