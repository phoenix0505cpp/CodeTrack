import { TtlCache } from '../cache.js';
import { fetchJson, fetchText } from './http.js';

const PROFILE_TTL_MS = 5 * 60 * 1000;
const profileCache = new TtlCache(PROFILE_TTL_MS);

function toDateStr(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

export async function fetchCodeforcesProfile(handle) {
  const cleanHandle = handle.trim();
  const encoded = encodeURIComponent(cleanHandle);

  const [infoRes, ratingRes, statusRes] = await Promise.all([
    fetchJson(`https://codeforces.com/api/user.info?handles=${encoded}`),
    fetchJson(`https://codeforces.com/api/user.rating?handle=${encoded}`),
    fetchJson(`https://codeforces.com/api/user.status?handle=${encoded}&from=1&count=10000`)
  ]);

  if (infoRes.status !== 'OK' || !infoRes.result?.length) {
    throw new Error(infoRes.comment || `Codeforces user "${cleanHandle}" not found`);
  }

  const user = infoRes.result[0];
  const ratings = ratingRes.status === 'OK' && Array.isArray(ratingRes.result) ? ratingRes.result : [];
  const submissions = statusRes.status === 'OK' && Array.isArray(statusRes.result) ? statusRes.result : [];

  const solvedProblems = new Map();
  const recentActivity = [];
  const seenRecent = new Set();

  for (const sub of submissions) {
    if (sub.verdict !== 'OK' || !sub.problem) continue;
    const key = sub.problem.contestId
      ? `${sub.problem.contestId}-${sub.problem.index}`
      : `${sub.problem.name}`;

    if (!solvedProblems.has(key)) {
      solvedProblems.set(key, sub.problem);
    }

    if (recentActivity.length < 6 && !seenRecent.has(key)) {
      seenRecent.add(key);
      recentActivity.push({
        title: `${sub.problem.index ? `${sub.problem.index}. ` : ''}${sub.problem.name}`,
        url: sub.problem.contestId
          ? `https://codeforces.com/contest/${sub.problem.contestId}/problem/${sub.problem.index}`
          : undefined,
        verdict: 'AC',
        rating: sub.problem.rating || null,
        tags: Array.isArray(sub.problem.tags) ? sub.problem.tags.slice(0, 3) : [],
        timestamp: sub.creationTimeSeconds * 1000
      });
    }
  }

  const difficultyBreakdown = { easy: 0, medium: 0, hard: 0, unrated: 0 };
  const tagCounts = {};

  for (const problem of solvedProblems.values()) {
    const r = problem.rating;
    if (!r) {
      difficultyBreakdown.unrated += 1;
    } else if (r < 1200) {
      difficultyBreakdown.easy += 1;
    } else if (r < 1800) {
      difficultyBreakdown.medium += 1;
    } else {
      difficultyBreakdown.hard += 1;
    }

    if (Array.isArray(problem.tags)) {
      for (const tag of problem.tags) {
        tagCounts[tag] = (tagCounts[tag] || 0) + 1;
      }
    }
  }

  const topTags = Object.entries(tagCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, count]) => ({ name, count }));

  const ratingHistory = ratings.map((entry) => {
    const timestamp = entry.ratingUpdateTimeSeconds * 1000;
    return {
      contestName: entry.contestName,
      contestUrl: `https://codeforces.com/contest/${entry.contestId}`,
      timestamp,
      date: toDateStr(timestamp),
      rating: entry.newRating,
      rank: entry.rank
    };
  });

  return {
    platform: 'codeforces',
    handle: user.handle,
    profileUrl: `https://codeforces.com/profile/${encodeURIComponent(user.handle)}`,
    avatar: user.titlePhoto || user.avatar || null,
    rankTitle: user.rank || 'unrated',
    currentRating: user.rating ?? null,
    peakRating: user.maxRating ?? user.rating ?? null,
    problemsSolved: solvedProblems.size,
    difficultyBreakdown,
    topTags,
    contestsCount: ratingHistory.length,
    ratingHistory,
    recentActivity
  };
}

export async function fetchLeetCodeProfile(handle) {
  const cleanHandle = handle.trim();
  const query = `
    query getUserProfile($username: String!) {
      matchedUser(username: $username) {
        username
        profile {
          realName
          userAvatar
          ranking
        }
        submitStats: submitStatsGlobal {
          acSubmissionNum {
            difficulty
            count
          }
        }
      }
      userContestRanking(username: $username) {
        attendedContestsCount
        rating
        globalRanking
        topPercentage
      }
      userContestRankingHistory(username: $username) {
        attended
        rating
        ranking
        contest {
          title
          startTime
        }
      }
    }
  `;

  const payload = await fetchJson('https://leetcode.com/graphql', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Referer: `https://leetcode.com/u/${encodeURIComponent(cleanHandle)}/`,
      Origin: 'https://leetcode.com'
    },
    body: JSON.stringify({
      query,
      variables: { username: cleanHandle }
    })
  });

  const matchedUser = payload?.data?.matchedUser;
  if (!matchedUser) {
    throw new Error(`LeetCode user "${cleanHandle}" not found`);
  }

  const acNums = matchedUser.submitStats?.acSubmissionNum || [];
  const difficultyMap = {};
  for (const item of acNums) {
    difficultyMap[item.difficulty.toLowerCase()] = item.count;
  }

  const problemsSolved =
    difficultyMap.all ??
    (difficultyMap.easy || 0) + (difficultyMap.medium || 0) + (difficultyMap.hard || 0);

  const ranking = payload?.data?.userContestRanking;
  const rawHistory = Array.isArray(payload?.data?.userContestRankingHistory)
    ? payload.data.userContestRankingHistory
    : [];

  const ratingHistory = rawHistory
    .filter((item) => item.attended && item.contest?.startTime)
    .map((item) => {
      const timestamp = Number(item.contest.startTime) * 1000;
      return {
        contestName: item.contest.title,
        timestamp,
        date: toDateStr(timestamp),
        rating: Math.round(Number(item.rating)),
        rank: item.ranking
      };
    });

  const currentRating = ranking?.rating ? Math.round(Number(ranking.rating)) : null;
  const historyRatings = ratingHistory.map((r) => r.rating);
  const peakRating =
    currentRating !== null || historyRatings.length > 0
      ? Math.max(...[currentRating, ...historyRatings].filter((v) => v !== null))
      : null;

  return {
    platform: 'leetcode',
    handle: matchedUser.username,
    profileUrl: `https://leetcode.com/u/${encodeURIComponent(matchedUser.username)}/`,
    avatar: matchedUser.profile?.userAvatar || null,
    rankTitle: matchedUser.profile?.ranking ? `Global #${matchedUser.profile.ranking.toLocaleString()}` : null,
    currentRating,
    peakRating,
    problemsSolved,
    difficultyBreakdown: {
      easy: difficultyMap.easy || 0,
      medium: difficultyMap.medium || 0,
      hard: difficultyMap.hard || 0
    },
    contestsCount: ranking?.attendedContestsCount ?? ratingHistory.length,
    ratingHistory,
    recentActivity: []
  };
}

export function parseCodeChefProfileHtml(html, handle) {
  if (!html || !html.includes('rating-number')) {
    throw new Error(`CodeChef user "${handle}" not found`);
  }

  const ratingMatch = html.match(/class=["']rating-number["'][^>]*>\s*(\d+)/i);
  const currentRating = ratingMatch ? Number(ratingMatch[1]) : null;

  const highestMatch = html.match(/Highest Rating\s*(\d+)/i);
  const peakRating = highestMatch ? Number(highestMatch[1]) : currentRating;

  const starsMatch = html.match(/class=["']rating-star["'][^>]*>([\s\S]*?)<\/div>/i);
  let stars = null;
  if (starsMatch) {
    const count = (starsMatch[1].match(/&#9733;|★/g) || []).length;
    if (count > 0) stars = `${count}★`;
  }

  const totalSolvedMatch =
    html.match(/Total Problems Solved:\s*(\d+)/i) ||
    html.match(/Fully Solved\s*\((\d+)\)/i);
  const problemsSolved = totalSolvedMatch ? Number(totalSolvedMatch[1]) : null;

  const avatarMatch = html.match(/class=["']profileImage["'][^>]*src=["']([^"']+)["']/i);
  const allRatingMatch = html.match(/var\s+all_rating\s*=\s*(\[[\s\S]*?\]);/);

  let ratingHistory = [];
  if (allRatingMatch) {
    try {
      const parsed = JSON.parse(allRatingMatch[1]);
      if (Array.isArray(parsed)) {
        ratingHistory = parsed
          .map((item) => {
            const year = Number(item.getyear);
            const month = Number(item.getmonth);
            const day = Number(item.getday);
            const rating = Number(item.rating);
            if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(rating)) {
              return null;
            }
            const timestamp = Date.UTC(year, Math.max(0, month - 1), day || 1);
            return {
              contestName: item.name || item.code || 'CodeChef Contest',
              contestUrl: item.code ? `https://www.codechef.com/${item.code}` : undefined,
              timestamp,
              date: toDateStr(timestamp),
              rating,
              rank: item.rank ? Number(item.rank) : undefined
            };
          })
          .filter(Boolean);
      }
    } catch {
      ratingHistory = [];
    }
  }

  return {
    platform: 'codechef',
    handle,
    profileUrl: `https://www.codechef.com/users/${encodeURIComponent(handle)}`,
    avatar: avatarMatch ? avatarMatch[1] : null,
    rankTitle: stars,
    currentRating,
    peakRating: Math.max(peakRating || 0, ...ratingHistory.map((r) => r.rating), 0) || null,
    problemsSolved,
    contestsCount: ratingHistory.length,
    ratingHistory,
    recentActivity: []
  };
}

export async function fetchCodeChefProfile(handle) {
  const cleanHandle = handle.trim();
  const html = await fetchText(`https://www.codechef.com/users/${encodeURIComponent(cleanHandle)}`);
  return parseCodeChefProfileHtml(html, cleanHandle);
}

function getAtCoderRankTitle(rating) {
  if (rating === null || rating === undefined) return 'Unrated';
  if (rating < 400) return 'Gray';
  if (rating < 800) return 'Brown';
  if (rating < 1200) return 'Green';
  if (rating < 1600) return 'Cyan';
  if (rating < 2000) return 'Blue';
  if (rating < 2400) return 'Yellow';
  if (rating < 2800) return 'Orange';
  return 'Red';
}

export async function fetchAtCoderProfile(handle) {
  const cleanHandle = handle.trim();
  const encoded = encodeURIComponent(cleanHandle);

  const [historyResult, acRankResult] = await Promise.allSettled([
    fetchJson(`https://atcoder.jp/users/${encoded}/history/json`),
    fetchJson(`https://kenkoooo.com/atcoder/atcoder-api/v3/user/ac_rank?user=${encoded}`)
  ]);

  if (historyResult.status === 'rejected') {
    throw new Error(`AtCoder user "${cleanHandle}" not found`);
  }

  const rawHistory = Array.isArray(historyResult.value) ? historyResult.value : [];
  const acCount =
    acRankResult.status === 'fulfilled' && typeof acRankResult.value?.count === 'number'
      ? acRankResult.value.count
      : null;

  // Verify user actually exists on AtCoder if they have 0 history and 0 AC count
  if (rawHistory.length === 0 && !acCount) {
    await fetchText(`https://atcoder.jp/users/${encoded}`);
  }

  const ratedContests = rawHistory.filter((item) => item.IsRated);
  const ratingHistory = ratedContests.map((item) => {
    const timestamp = Date.parse(item.EndTime);
    return {
      contestName: item.ContestName,
      contestUrl: item.ContestScreenName
        ? `https://atcoder.jp/contests/${item.ContestScreenName.split('.')[0]}`
        : undefined,
      timestamp,
      date: toDateStr(timestamp),
      rating: Number(item.NewRating),
      rank: item.Place
    };
  });

  const currentRating =
    ratingHistory.length > 0 ? ratingHistory[ratingHistory.length - 1].rating : null;
  const peakRating =
    ratingHistory.length > 0 ? Math.max(...ratingHistory.map((r) => r.rating)) : null;

  return {
    platform: 'atcoder',
    handle: cleanHandle,
    profileUrl: `https://atcoder.jp/users/${encoded}`,
    avatar: null,
    rankTitle: getAtCoderRankTitle(currentRating),
    currentRating,
    peakRating,
    problemsSolved: acCount,
    contestsCount: ratingHistory.length,
    ratingHistory,
    recentActivity: []
  };
}

const PROFILE_FETCHERS = {
  codeforces: fetchCodeforcesProfile,
  leetcode: fetchLeetCodeProfile,
  codechef: fetchCodeChefProfile,
  atcoder: fetchAtCoderProfile
};

export async function getAggregatedProfiles(handles = {}, { forceRefresh = false } = {}) {
  const configured = Object.entries(handles)
    .filter(([platform, handle]) => PROFILE_FETCHERS[platform] && typeof handle === 'string' && handle.trim())
    .map(([platform, handle]) => [platform, handle.trim()]);

  const results = await Promise.allSettled(
    configured.map(([platform, handle]) =>
      profileCache.getOrFetch(
        `profile:${platform}:${handle.toLowerCase()}`,
        PROFILE_TTL_MS,
        () => PROFILE_FETCHERS[platform](handle),
        { forceRefresh }
      )
    )
  );

  const profiles = {};
  const errors = {};

  results.forEach((result, index) => {
    const [platform, handle] = configured[index];
    if (result.status === 'fulfilled') {
      profiles[platform] = {
        ...result.value.data,
        cached: result.value.cached,
        stale: result.value.stale
      };
    } else {
      errors[platform] = {
        handle,
        message: result.reason?.message || `Failed to load ${platform} profile`
      };
    }
  });

  let totalProblemsSolved = 0;
  let totalContests = 0;
  let highestCurrent = null;
  let highestPeak = null;

  for (const [platform, profile] of Object.entries(profiles)) {
    if (typeof profile.problemsSolved === 'number') {
      totalProblemsSolved += profile.problemsSolved;
    }
    totalContests += profile.contestsCount || 0;

    if (
      typeof profile.currentRating === 'number' &&
      (!highestCurrent || profile.currentRating > highestCurrent.rating)
    ) {
      highestCurrent = { rating: profile.currentRating, platform };
    }

    if (
      typeof profile.peakRating === 'number' &&
      (!highestPeak || profile.peakRating > highestPeak.rating)
    ) {
      highestPeak = { rating: profile.peakRating, platform };
    }
  }

  return {
    summary: {
      totalProblemsSolved,
      totalContests,
      connectedCount: Object.keys(profiles).length,
      highestCurrentRating: highestCurrent,
      highestPeakRating: highestPeak
    },
    profiles,
    errors,
    fetchedAt: new Date().toISOString()
  };
}
