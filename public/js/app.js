import { api } from './api.js';
import { renderRatingChart } from './chart.js';
import {
  PLATFORM_META,
  escapeHtml,
  formatCountdown,
  formatDuration,
  formatLocalDateTime,
  formatNumber
} from './utils.js';

const STORAGE_THEME_KEY = 'codetrack.theme';
const STORAGE_HANDLES_KEY = 'codetrack.handles';

const SAMPLE_HANDLES = {
  codeforces: 'tourist',
  leetcode: 'neal_wu',
  codechef: 'gennady.korotkevich',
  atcoder: 'tourist'
};

const state = {
  activeView: 'dashboard',
  contests: [],
  contestsMeta: null,
  contestFilters: {
    platform: 'all',
    status: 'all',
    search: ''
  },
  handles: {
    codeforces: '',
    leetcode: '',
    codechef: '',
    atcoder: ''
  },
  profilesData: null,
  chartVisiblePlatforms: new Set(['codeforces', 'leetcode', 'codechef', 'atcoder']),
  bookmarks: {
    contests: [],
    problems: []
  },
  problemStatusFilter: 'all'
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

function showToast(message, type = 'info') {
  const container = $('#toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3200);
}

// Theme management
function initTheme() {
  const saved = localStorage.getItem(STORAGE_THEME_KEY);
  const theme = saved === 'light' || saved === 'dark' ? saved : 'dark';
  document.documentElement.setAttribute('data-theme', theme);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem(STORAGE_THEME_KEY, next);
}

// Navigation
function switchView(viewName) {
  state.activeView = viewName;
  $$('.nav-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.view === viewName);
  });
  $$('.view-section').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${viewName}`);
  });
}

// Live countdown ticker (updates every 1 second without re-rendering cards)
function startCountdownTicker() {
  const tick = () => {
    const now = Date.now();
    $$('[data-countdown-ms]').forEach((el) => {
      const targetMs = Number(el.dataset.countdownMs);
      if (!Number.isFinite(targetMs)) return;
      if (targetMs <= now) {
        el.textContent = el.dataset.expiredLabel || 'Ended';
      } else {
        el.textContent = formatCountdown(targetMs, now);
      }
    });
  };
  tick();
  setInterval(tick, 1000);
}

// Badges in header
function updateNavBadges() {
  $('#nav-contests-badge').textContent = String(state.contests.length);
  const totalSaved = state.bookmarks.contests.length + state.bookmarks.problems.length;
  $('#nav-bookmarks-badge').textContent = String(totalSaved);
}

function isContestBookmarked(contestId) {
  return state.bookmarks.contests.some((c) => c.id === contestId);
}

// Render Contests View + Dashboard Mini-Feed
function renderContestPlatformStatus() {
  const container = $('#contest-platform-status');
  const platforms = state.contestsMeta?.platforms;
  if (!platforms) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = Object.entries(platforms)
    .map(([platform, info]) => {
      const meta = PLATFORM_META[platform] || PLATFORM_META.other;
      const title = info.error ? `${meta.name}: ${info.error}` : `${meta.name}: ${info.count} contests`;
      return `
        <span class="sync-pill" title="${escapeHtml(title)}">
          <span class="sync-dot ${escapeHtml(info.status)}"></span>
          <span>${escapeHtml(meta.short)} (${info.count})</span>
        </span>
      `;
    })
    .join('');
}

function createContestCardHtml(contest) {
  const meta = PLATFORM_META[contest.platform] || PLATFORM_META.other;
  const bookmarked = isContestBookmarked(contest.id);
  const isLive = contest.status === 'live';
  const targetMs = isLive ? contest.endTimeMs : contest.startTimeMs;
  const countdownLabel = isLive ? 'Ends in' : 'Starts in';

  return `
    <article class="card contest-card ${isLive ? 'is-live' : ''}">
      <div>
        <div class="contest-card-top">
          <span class="platform-pill ${escapeHtml(contest.platform)}">
            <span class="dot dot-${escapeHtml(contest.platform)}"></span>
            ${escapeHtml(meta.name)}
          </span>
          ${
            isLive
              ? '<span class="badge badge-live">LIVE</span>'
              : `<span class="badge badge-subtle">${formatDuration(contest.durationSeconds)}</span>`
          }
        </div>
        <h3 class="contest-title" style="margin-top: 0.65rem;">${escapeHtml(contest.name)}</h3>
      </div>

      <div>
        <div class="contest-meta" style="margin-bottom: 0.65rem;">
          <div>
            <span class="muted-text" style="display:block;font-size:0.7rem;">Start</span>
            <strong>${escapeHtml(formatLocalDateTime(contest.startTimeMs))}</strong>
          </div>
          <div>
            <span class="muted-text" style="display:block;font-size:0.7rem;">Duration</span>
            <strong>${escapeHtml(formatDuration(contest.durationSeconds))}</strong>
          </div>
        </div>

        <div class="contest-countdown-box">
          <span class="countdown-label">${countdownLabel}</span>
          <span class="countdown-timer" data-countdown-ms="${targetMs}" data-expired-label="${isLive ? 'Ended' : 'Started'}">
            ${formatCountdown(targetMs)}
          </span>
        </div>

        <div class="contest-actions" style="margin-top: 0.75rem;">
          <button
            type="button"
            class="bookmark-btn ${bookmarked ? 'bookmarked' : ''}"
            data-toggle-contest-bookmark="${escapeHtml(contest.id)}"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="${bookmarked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
            <span>${bookmarked ? 'Saved' : 'Bookmark'}</span>
          </button>
          <a href="${escapeHtml(contest.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">
            Open &nearr;
          </a>
        </div>
      </div>
    </article>
  `;
}

function renderContests() {
  renderContestPlatformStatus();

  const { platform, status, search } = state.contestFilters;
  const query = search.trim().toLowerCase();

  const filtered = state.contests.filter((c) => {
    if (platform !== 'all' && c.platform !== platform) return false;
    if (status !== 'all' && c.status !== status) return false;
    if (query && !c.name.toLowerCase().includes(query) && !c.platform.includes(query)) return false;
    return true;
  });

  const live = filtered.filter((c) => c.status === 'live');
  const upcoming = filtered.filter((c) => c.status === 'upcoming');

  const liveWrapper = $('#live-contests-wrapper');
  const liveGrid = $('#live-contests-grid');
  if (live.length > 0 && status !== 'upcoming') {
    liveWrapper.classList.remove('hidden');
    liveGrid.innerHTML = live.map(createContestCardHtml).join('');
  } else {
    liveWrapper.classList.add('hidden');
    liveGrid.innerHTML = '';
  }

  const upcomingGrid = $('#upcoming-contests-grid');
  $('#upcoming-contests-count').textContent = `${upcoming.length} upcoming`;
  if (upcoming.length === 0) {
    upcomingGrid.innerHTML = `
      <div class="card empty-state" style="grid-column: 1 / -1;">
        <p>No contests match your current filters.</p>
      </div>
    `;
  } else {
    upcomingGrid.innerHTML = upcoming.map(createContestCardHtml).join('');
  }

  // Also update dashboard mini feed
  const miniFeed = $('#dashboard-upcoming-mini');
  const nextThree = state.contests.slice(0, 4);
  if (nextThree.length === 0) {
    miniFeed.innerHTML = '<div class="empty-state compact"><p>No upcoming contests loaded.</p></div>';
  } else {
    miniFeed.innerHTML = nextThree
      .map((c) => {
        const meta = PLATFORM_META[c.platform] || PLATFORM_META.other;
        const targetMs = c.status === 'live' ? c.endTimeMs : c.startTimeMs;
        return `
          <a href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer" class="mini-contest-item">
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:0.4rem;margin-bottom:0.15rem;">
                <span class="dot dot-${escapeHtml(c.platform)}"></span>
                <span class="muted-text" style="font-size:0.72rem;">${escapeHtml(meta.name)}</span>
                ${c.status === 'live' ? '<span class="badge badge-live" style="padding:0.05rem 0.35rem;font-size:0.65rem;">LIVE</span>' : ''}
              </div>
              <div class="mini-contest-title">${escapeHtml(c.name)}</div>
            </div>
            <span class="mini-contest-time" data-countdown-ms="${targetMs}">${formatCountdown(targetMs)}</span>
          </a>
        `;
      })
      .join('');
  }
}

// Render Dashboard Profiles
function renderDashboard() {
  const data = state.profilesData;
  const summary = data?.summary;
  const profiles = data?.profiles || {};
  const errors = data?.errors || {};

  if (!data || summary.connectedCount === 0) {
    $('#kpi-total-solved').textContent = '—';
    $('#kpi-solved-meta').textContent = 'Connect handles above to aggregate';
    $('#kpi-current-rating').textContent = '—';
    $('#kpi-current-meta').textContent = 'No active rating loaded';
    $('#kpi-peak-rating').textContent = '—';
    $('#kpi-peak-meta').textContent = 'Across linked platforms';
    $('#kpi-total-contests').textContent = `${state.bookmarks.contests.length}`;
    $('#kpi-contests-meta').textContent = `${state.bookmarks.contests.length} bookmarked contests`;
  } else {
    $('#kpi-total-solved').textContent = formatNumber(summary.totalProblemsSolved);
    $('#kpi-solved-meta').textContent = `Across ${summary.connectedCount} connected platform${summary.connectedCount > 1 ? 's' : ''}`;

    if (summary.highestCurrentRating) {
      const m = PLATFORM_META[summary.highestCurrentRating.platform];
      $('#kpi-current-rating').textContent = formatNumber(summary.highestCurrentRating.rating);
      $('#kpi-current-meta').textContent = `Highest on ${m?.name || summary.highestCurrentRating.platform}`;
    } else {
      $('#kpi-current-rating').textContent = '—';
      $('#kpi-current-meta').textContent = 'No contest rating found';
    }

    if (summary.highestPeakRating) {
      const m = PLATFORM_META[summary.highestPeakRating.platform];
      $('#kpi-peak-rating').textContent = formatNumber(summary.highestPeakRating.rating);
      $('#kpi-peak-meta').textContent = `Peak on ${m?.name || summary.highestPeakRating.platform}`;
    } else {
      $('#kpi-peak-rating').textContent = '—';
      $('#kpi-peak-meta').textContent = 'Across linked platforms';
    }

    $('#kpi-total-contests').textContent = `${formatNumber(summary.totalContests)}`;
    $('#kpi-contests-meta').textContent = `${state.bookmarks.contests.length} bookmarked • ${state.bookmarks.problems.length} saved problems`;
  }

  $('#profiles-last-synced').textContent = data?.fetchedAt
    ? `Synced ${new Date(data.fetchedAt).toLocaleTimeString()}`
    : '';

  // Rating progression chart
  renderRatingChart($('#rating-chart-container'), profiles, state.chartVisiblePlatforms);

  // Solved breakdown
  const breakdownEl = $('#solved-breakdown');
  const solvedPlatforms = Object.entries(profiles).filter(
    ([, p]) => typeof p.problemsSolved === 'number' && p.problemsSolved > 0
  );

  if (solvedPlatforms.length === 0) {
    breakdownEl.innerHTML = '<div class="empty-state compact"><p>No solved problem metrics yet.</p></div>';
  } else {
    const total = solvedPlatforms.reduce((acc, [, p]) => acc + p.problemsSolved, 0) || 1;
    const rowsHtml = solvedPlatforms
      .sort((a, b) => b[1].problemsSolved - a[1].problemsSolved)
      .map(([platform, p]) => {
        const meta = PLATFORM_META[platform] || PLATFORM_META.other;
        const pct = Math.round((p.problemsSolved / total) * 100);
        return `
          <div class="breakdown-row">
            <div class="breakdown-row-head">
              <span>${escapeHtml(meta.name)}</span>
              <span style="font-family:var(--font-mono);">${formatNumber(p.problemsSolved)} (${pct}%)</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${pct}%;background:${meta.color};"></div>
            </div>
          </div>
        `;
      })
      .join('');

    // Aggregate Easy / Medium / Hard if available (Codeforces + LeetCode)
    let easy = 0;
    let medium = 0;
    let hard = 0;
    for (const p of Object.values(profiles)) {
      if (p.difficultyBreakdown) {
        easy += p.difficultyBreakdown.easy || 0;
        medium += p.difficultyBreakdown.medium || 0;
        hard += p.difficultyBreakdown.hard || 0;
      }
    }

    const diffHtml =
      easy + medium + hard > 0
        ? `
        <div class="difficulty-chips">
          <span class="diff-chip">Easy: ${easy}</span>
          <span class="diff-chip">Medium: ${medium}</span>
          <span class="diff-chip">Hard: ${hard}</span>
        </div>
      `
        : '';

    breakdownEl.innerHTML = rowsHtml + diffHtml;
  }

  // Per-platform cards
  const cardsGrid = $('#platform-cards-grid');
  cardsGrid.innerHTML = ['codeforces', 'leetcode', 'codechef', 'atcoder']
    .map((platform) => {
      const meta = PLATFORM_META[platform];
      const profile = profiles[platform];
      const err = errors[platform];
      const configuredHandle = state.handles[platform];

      if (profile) {
        return `
          <article class="card platform-card">
            <div class="platform-card-head">
              <span class="platform-pill ${platform}">
                <span class="dot dot-${platform}"></span>${meta.name}
              </span>
              <span class="platform-rank">${escapeHtml(profile.rankTitle || 'Connected')}</span>
            </div>
            <div>
              <a class="platform-handle-link" href="${escapeHtml(profile.profileUrl)}" target="_blank" rel="noopener noreferrer">
                @${escapeHtml(profile.handle)} &nearr;
              </a>
            </div>
            <div class="platform-stats-grid">
              <div class="stat-box">
                <span class="stat-box-label">Rating</span>
                <span class="stat-box-val">${formatNumber(profile.currentRating)}</span>
              </div>
              <div class="stat-box">
                <span class="stat-box-label">Peak</span>
                <span class="stat-box-val">${formatNumber(profile.peakRating)}</span>
              </div>
              <div class="stat-box">
                <span class="stat-box-label">Solved</span>
                <span class="stat-box-val">${formatNumber(profile.problemsSolved)}</span>
              </div>
              <div class="stat-box">
                <span class="stat-box-label">Contests</span>
                <span class="stat-box-val">${formatNumber(profile.contestsCount)}</span>
              </div>
            </div>
          </article>
        `;
      }

      if (err) {
        return `
          <article class="card platform-card">
            <div class="platform-card-head">
              <span class="platform-pill ${platform}">
                <span class="dot dot-${platform}"></span>${meta.name}
              </span>
              <span class="badge" style="background:rgba(239,68,68,0.14);color:#f87171;">Error</span>
            </div>
            <p class="muted-text" style="margin:0;font-size:0.83rem;">
              Handle <strong>${escapeHtml(err.handle)}</strong>: ${escapeHtml(err.message)}
            </p>
          </article>
        `;
      }

      return `
        <article class="card platform-card">
          <div class="platform-card-head">
            <span class="platform-pill ${platform}">
              <span class="dot dot-${platform}"></span>${meta.name}
            </span>
            <span class="badge badge-subtle">Not linked</span>
          </div>
          <p class="muted-text" style="margin:0;font-size:0.83rem;">
            ${configuredHandle ? `Ready to sync @${escapeHtml(configuredHandle)}` : `Add your ${meta.name} handle above to view stats.`}
          </p>
        </article>
      `;
    })
    .join('');

  // Extra Codeforces insights (Top tags & recent AC)
  const cf = profiles.codeforces;
  const insightsRow = $('#extra-insights-row');
  if (cf && (cf.topTags?.length || cf.recentActivity?.length)) {
    insightsRow.classList.remove('hidden');
    $('#top-tags-list').innerHTML = (cf.topTags || [])
      .map((t) => `<span class="tag-badge">${escapeHtml(t.name)} <strong>${t.count}</strong></span>`)
      .join('');

    $('#recent-activity-list').innerHTML = (cf.recentActivity || [])
      .map(
        (act) => `
        <div class="activity-row">
          <a href="${escapeHtml(act.url || '#')}" target="_blank" rel="noopener noreferrer">
            ${escapeHtml(act.title)}
          </a>
          <span class="badge badge-subtle">${act.rating ? `${act.rating}` : 'AC'}</span>
        </div>
      `
      )
      .join('');
  } else {
    insightsRow.classList.add('hidden');
  }
}

// Render Bookmarks View
function renderBookmarks() {
  updateNavBadges();

  // Problems list
  const problems = state.bookmarks.problems.filter((p) => {
    if (state.problemStatusFilter !== 'all' && p.status !== state.problemStatusFilter) return false;
    return true;
  });

  $('#saved-problems-summary').textContent = `${state.bookmarks.problems.length} saved problem${state.bookmarks.problems.length === 1 ? '' : 's'}`;
  const problemsListEl = $('#saved-problems-list');

  if (problems.length === 0) {
    problemsListEl.innerHTML = `
      <div class="empty-state compact">
        <p>No saved problems in this filter. Click <strong>+ Save Problem</strong> to add one.</p>
      </div>
    `;
  } else {
    problemsListEl.innerHTML = problems
      .map((prob) => {
        const meta = PLATFORM_META[prob.platform] || PLATFORM_META.other;
        const statusLabel = prob.status === 'solved' ? 'Solved' : prob.status === 'review' ? 'Review' : 'Todo';
        const tagsHtml = (prob.tags || [])
          .map((t) => `<span class="badge badge-subtle">${escapeHtml(t)}</span>`)
          .join('');
        return `
          <div class="problem-item" data-problem-id="${escapeHtml(prob.id)}">
            <div class="problem-item-head">
              <div>
                ${
                  prob.url
                    ? `<a class="problem-title-link" href="${escapeHtml(prob.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(prob.title)} &nearr;</a>`
                    : `<span class="problem-title-link">${escapeHtml(prob.title)}</span>`
                }
              </div>
              <div class="problem-badges">
                <span class="platform-pill ${escapeHtml(prob.platform)}">${escapeHtml(meta.short)}</span>
                <span class="badge badge-subtle">${escapeHtml(prob.difficulty || 'Medium')}</span>
                <button type="button" class="status-btn ${escapeHtml(prob.status)}" data-cycle-problem-status="${escapeHtml(prob.id)}" title="Click to cycle status">
                  ${statusLabel}
                </button>
              </div>
            </div>
            ${prob.notes ? `<p class="problem-notes">${escapeHtml(prob.notes)}</p>` : ''}
            <div class="problem-item-footer">
              <div class="problem-badges">${tagsHtml}</div>
              <button type="button" class="btn btn-ghost btn-sm" data-delete-problem="${escapeHtml(prob.id)}" style="color:var(--danger);">
                Remove
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // Bookmarked contests list
  const contests = state.bookmarks.contests;
  $('#bookmarked-contests-summary').textContent = `${contests.length} bookmarked contest${contests.length === 1 ? '' : 's'}`;
  const contestsListEl = $('#bookmarked-contests-list');

  if (contests.length === 0) {
    contestsListEl.innerHTML = `
      <div class="empty-state compact">
        <p>Bookmark upcoming contests from the Contest Calendar to track them here.</p>
      </div>
    `;
  } else {
    contestsListEl.innerHTML = contests
      .map((c) => {
        const meta = PLATFORM_META[c.platform] || PLATFORM_META.other;
        const startMs = c.startTime ? Date.parse(c.startTime) : null;
        return `
          <div class="problem-item">
            <div class="problem-item-head">
              <a class="problem-title-link" href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">
                ${escapeHtml(c.name)} &nearr;
              </a>
              <span class="platform-pill ${escapeHtml(c.platform)}">${escapeHtml(meta.short)}</span>
            </div>
            <div class="problem-item-footer">
              <span class="muted-text" style="font-size:0.8rem;">
                ${startMs ? `${formatLocalDateTime(startMs)} • ` : ''}
                ${
                  startMs
                    ? `<strong style="font-family:var(--font-mono);" data-countdown-ms="${startMs}" data-expired-label="Started">${formatCountdown(startMs)}</strong>`
                    : ''
                }
              </span>
              <button type="button" class="btn btn-ghost btn-sm" data-remove-contest-bookmark="${escapeHtml(c.id)}" style="color:var(--danger);">
                Remove
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }
}

// Data Loading
async function loadContests({ refresh = false } = {}) {
  try {
    const res = await api.getContests({ refresh });
    state.contests = res.contests || [];
    state.contestsMeta = res.meta || null;
    updateNavBadges();
    renderContests();
  } catch (err) {
    showToast(`Failed to load contests: ${err.message}`, 'error');
  }
}

async function loadBookmarks() {
  try {
    const data = await api.getBookmarks();
    state.bookmarks = {
      contests: data.contests || [],
      problems: data.problems || []
    };
    renderBookmarks();
    renderContests();
    renderDashboard();
  } catch (err) {
    showToast(`Failed to load bookmarks: ${err.message}`, 'error');
  }
}

function syncHandleInputsFromState() {
  for (const key of ['codeforces', 'leetcode', 'codechef', 'atcoder']) {
    const input = $(`#input-handle-${key}`);
    if (input) input.value = state.handles[key] || '';
  }
}

function readHandlesFromInputs() {
  const handles = {};
  for (const key of ['codeforces', 'leetcode', 'codechef', 'atcoder']) {
    handles[key] = ($(`#input-handle-${key}`)?.value || '').trim();
  }
  state.handles = handles;
  localStorage.setItem(STORAGE_HANDLES_KEY, JSON.stringify(handles));
  return handles;
}

async function loadProfiles({ refresh = false } = {}) {
  const handles = readHandlesFromInputs();
  const hasAny = Object.values(handles).some(Boolean);
  if (!hasAny) {
    state.profilesData = null;
    renderDashboard();
    return;
  }

  const btn = $('#btn-load-profiles');
  btn.disabled = true;
  btn.textContent = 'Loading...';

  try {
    const data = await api.fetchProfiles(handles, { refresh, saveHandles: true });
    state.profilesData = data;
    renderDashboard();
    const errorPlatforms = Object.keys(data.errors || {});
    if (errorPlatforms.length > 0) {
      showToast(`Loaded profiles with warnings for: ${errorPlatforms.join(', ')}`, 'error');
    } else if (refresh) {
      showToast('Profiles synced successfully', 'success');
    }
  } catch (err) {
    showToast(`Profile aggregation failed: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span>Aggregate Profiles</span>';
  }
}

async function toggleContestBookmark(contestId) {
  const existing = isContestBookmarked(contestId);
  try {
    if (existing) {
      await api.removeBookmarkedContest(contestId);
      state.bookmarks.contests = state.bookmarks.contests.filter((c) => c.id !== contestId);
      showToast('Removed contest bookmark', 'info');
    } else {
      const contest = state.contests.find((c) => c.id === contestId);
      if (!contest) return;
      const res = await api.bookmarkContest(contest);
      if (res.item) {
        state.bookmarks.contests.unshift(res.item);
      }
      showToast('Contest bookmarked', 'success');
    }
    renderContests();
    renderBookmarks();
    renderDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Event Bindings
function bindEvents() {
  $('#btn-theme-toggle').addEventListener('click', toggleTheme);

  $$('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchView(tab.dataset.view));
  });

  $$('[data-jump-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.jumpView));
  });

  $('#btn-refresh-all').addEventListener('click', async () => {
    const icon = $('#btn-refresh-all .icon-spin-target');
    icon.classList.add('spinning');
    await Promise.all([loadContests({ refresh: true }), loadProfiles({ refresh: true })]);
    icon.classList.remove('spinning');
  });

  $('#handles-form').addEventListener('submit', (e) => {
    e.preventDefault();
    loadProfiles({ refresh: false });
  });

  $('#btn-demo-handles').addEventListener('click', () => {
    state.handles = { ...SAMPLE_HANDLES };
    syncHandleInputsFromState();
    loadProfiles({ refresh: false });
  });

  // Chart platform toggles
  $$('#chart-platform-toggles .legend-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      const p = pill.dataset.platform;
      if (state.chartVisiblePlatforms.has(p)) {
        if (state.chartVisiblePlatforms.size > 1) {
          state.chartVisiblePlatforms.delete(p);
          pill.classList.remove('active');
        }
      } else {
        state.chartVisiblePlatforms.add(p);
        pill.classList.add('active');
      }
      renderRatingChart(
        $('#rating-chart-container'),
        state.profilesData?.profiles || {},
        state.chartVisiblePlatforms
      );
    });
  });

  // Contest filters
  $$('[data-contest-platform]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('[data-contest-platform]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.contestFilters.platform = btn.dataset.contestPlatform;
      renderContests();
    });
  });

  $$('[data-contest-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('[data-contest-status]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.contestFilters.status = btn.dataset.contestStatus;
      renderContests();
    });
  });

  $('#contest-search-input').addEventListener('input', (e) => {
    state.contestFilters.search = e.target.value;
    renderContests();
  });

  // Delegated click handlers for Contests & Bookmarks
  document.addEventListener('click', async (e) => {
    const bookmarkBtn = e.target.closest('[data-toggle-contest-bookmark]');
    if (bookmarkBtn) {
      await toggleContestBookmark(bookmarkBtn.dataset.toggleContestBookmark);
      return;
    }

    const removeContestBtn = e.target.closest('[data-remove-contest-bookmark]');
    if (removeContestBtn) {
      await toggleContestBookmark(removeContestBtn.dataset.removeContestBookmark);
      return;
    }

    const cycleBtn = e.target.closest('[data-cycle-problem-status]');
    if (cycleBtn) {
      const id = cycleBtn.dataset.cycleProblemStatus;
      const prob = state.bookmarks.problems.find((p) => p.id === id);
      if (!prob) return;
      const order = ['todo', 'solved', 'review'];
      const nextStatus = order[(order.indexOf(prob.status) + 1) % order.length];
      try {
        const res = await api.updateProblem(id, { status: nextStatus });
        Object.assign(prob, res.item);
        renderBookmarks();
      } catch (err) {
        showToast(err.message, 'error');
      }
      return;
    }

    const deleteProbBtn = e.target.closest('[data-delete-problem]');
    if (deleteProbBtn) {
      const id = deleteProbBtn.dataset.deleteProblem;
      try {
        await api.removeProblem(id);
        state.bookmarks.problems = state.bookmarks.problems.filter((p) => p.id !== id);
        renderBookmarks();
        renderDashboard();
        showToast('Removed problem from practice list', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });

  // Problem form toggle & submission
  const problemForm = $('#add-problem-form');
  $('#btn-toggle-problem-form').addEventListener('click', () => {
    problemForm.classList.toggle('hidden');
  });
  $('#btn-cancel-problem').addEventListener('click', () => {
    problemForm.classList.add('hidden');
    problemForm.reset();
  });

  problemForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(problemForm);
    const payload = {
      title: formData.get('title'),
      platform: formData.get('platform'),
      url: formData.get('url'),
      difficulty: formData.get('difficulty'),
      tags: formData.get('tags'),
      status: formData.get('status'),
      notes: formData.get('notes')
    };

    try {
      const res = await api.addProblem(payload);
      state.bookmarks.problems.unshift(res.item);
      problemForm.reset();
      problemForm.classList.add('hidden');
      renderBookmarks();
      renderDashboard();
      showToast('Problem saved to practice list', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $$('[data-problem-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('[data-problem-status]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.problemStatusFilter = btn.dataset.problemStatus;
      renderBookmarks();
    });
  });
}

// App Initialization
async function init() {
  initTheme();
  bindEvents();
  startCountdownTicker();

  // Restore saved handles (server store -> fallback to localStorage)
  try {
    const localHandles = JSON.parse(localStorage.getItem(STORAGE_HANDLES_KEY) || '{}');
    const serverHandlesRes = await api.getHandles().catch(() => ({ handles: {} }));
    state.handles = {
      codeforces: serverHandlesRes.handles?.codeforces || localHandles.codeforces || '',
      leetcode: serverHandlesRes.handles?.leetcode || localHandles.leetcode || '',
      codechef: serverHandlesRes.handles?.codechef || localHandles.codechef || '',
      atcoder: serverHandlesRes.handles?.atcoder || localHandles.atcoder || ''
    };
  } catch {
    // Keep empty defaults
  }

  syncHandleInputsFromState();
  renderDashboard();

  await Promise.all([loadContests(), loadBookmarks()]);
  if (Object.values(state.handles).some(Boolean)) {
    await loadProfiles();
  }
}

init();
