import { PLATFORM_META, escapeHtml, formatNumber } from './utils.js';

function buildSmoothPath(points) {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
  }

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? i : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function filterByRange(points, range) {
  if (range === 'last10') return points.slice(-10);
  if (range === '6m') {
    const cutoff = Date.now() - 183 * 86400 * 1000;
    const filtered = points.filter((p) => p.timestamp >= cutoff);
    return filtered.length > 0 ? filtered : points.slice(-5);
  }
  if (range === '1y') {
    const cutoff = Date.now() - 365 * 86400 * 1000;
    const filtered = points.filter((p) => p.timestamp >= cutoff);
    return filtered.length > 0 ? filtered : points.slice(-8);
  }
  return points;
}

export function renderRatingChart(container, profiles, visiblePlatforms, range = 'all') {
  const series = [];

  for (const [platform, profile] of Object.entries(profiles || {})) {
    if (!visiblePlatforms.has(platform)) continue;
    const history = Array.isArray(profile?.ratingHistory) ? profile.ratingHistory : [];
    if (history.length === 0) continue;

    const sorted = [...history]
      .filter((p) => Number.isFinite(p.timestamp) && Number.isFinite(p.rating))
      .sort((a, b) => a.timestamp - b.timestamp);

    const withDelta = sorted.map((pt, idx) => ({
      ...pt,
      delta: idx > 0 ? pt.rating - sorted[idx - 1].rating : 0
    }));

    const ranged = filterByRange(withDelta, range);
    if (ranged.length > 0) {
      series.push({
        platform,
        color: PLATFORM_META[platform]?.color || '#6366f1',
        name: PLATFORM_META[platform]?.name || platform,
        points: ranged
      });
    }
  }

  if (series.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <p>No rated contest history to display for the selected platforms.</p>
      </div>
    `;
    return;
  }

  const allPoints = series.flatMap((s) =>
    s.points.map((pt) => ({
      ...pt,
      platform: s.platform,
      platformName: s.name,
      color: s.color
    }))
  );

  let minT = Math.min(...allPoints.map((p) => p.timestamp));
  let maxT = Math.max(...allPoints.map((p) => p.timestamp));
  if (minT === maxT) {
    minT -= 86400 * 1000 * 15;
    maxT += 86400 * 1000 * 15;
  }

  let minR = Math.min(...allPoints.map((p) => p.rating));
  let maxR = Math.max(...allPoints.map((p) => p.rating));
  const rPad = Math.max(90, Math.round((maxR - minR) * 0.14));
  minR = Math.max(0, Math.floor((minR - rPad) / 100) * 100);
  maxR = Math.ceil((maxR + rPad) / 100) * 100;
  if (minR === maxR) maxR = minR + 200;

  const width = 760;
  const height = 300;
  const pad = { top: 20, right: 22, bottom: 34, left: 50 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const xOf = (t) => pad.left + ((t - minT) / (maxT - minT)) * plotW;
  const yOf = (r) => pad.top + plotH - ((r - minR) / (maxR - minR)) * plotH;

  // Rating tier subtle bands
  const tierBands = [
    { min: 0, max: 1200, color: 'rgba(148, 163, 184, 0.04)' },
    { min: 1200, max: 1600, color: 'rgba(16, 185, 129, 0.04)' },
    { min: 1600, max: 1900, color: 'rgba(59, 130, 246, 0.045)' },
    { min: 1900, max: 2400, color: 'rgba(168, 85, 247, 0.05)' },
    { min: 2400, max: 5000, color: 'rgba(239, 68, 68, 0.05)' }
  ]
    .map((band) => {
      const topVal = Math.min(maxR, band.max);
      const botVal = Math.max(minR, band.min);
      if (topVal <= botVal) return '';
      const y1 = yOf(topVal);
      const y2 = yOf(botVal);
      return `<rect x="${pad.left}" y="${y1.toFixed(1)}" width="${plotW}" height="${(y2 - y1).toFixed(1)}" fill="${band.color}" />`;
    })
    .join('');

  const yTicks = [];
  for (let i = 0; i <= 4; i++) {
    const val = Math.round(minR + ((maxR - minR) * i) / 4);
    yTicks.push({ val, y: yOf(val) });
  }

  const xTicks = [];
  for (let i = 0; i <= 4; i++) {
    const t = minT + ((maxT - minT) * i) / 4;
    const label = new Date(t).toLocaleDateString(undefined, {
      month: 'short',
      year: '2-digit'
    });
    xTicks.push({ label, x: xOf(t) });
  }

  const defsSvg = series
    .map(
      (s) => `
      <linearGradient id="grad-${s.platform}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${s.color}" stop-opacity="0.28" />
        <stop offset="100%" stop-color="${s.color}" stop-opacity="0.01" />
      </linearGradient>
    `
    )
    .join('');

  const gridSvg = yTicks
    .map(
      (tick) => `
      <line x1="${pad.left}" y1="${tick.y}" x2="${width - pad.right}" y2="${tick.y}"
        stroke="currentColor" stroke-opacity="0.09" stroke-dasharray="4 4" />
      <text x="${pad.left - 8}" y="${tick.y + 4}" text-anchor="end"
        fill="var(--text-dim)" font-size="11" font-family="var(--font-mono)">${tick.val}</text>
    `
    )
    .join('');

  const xLabelsSvg = xTicks
    .map(
      (tick) => `
      <text x="${tick.x}" y="${height - 8}" text-anchor="middle"
        fill="var(--text-dim)" font-size="11" font-family="var(--font-mono)">${escapeHtml(tick.label)}</text>
    `
    )
    .join('');

  const pathsSvg = series
    .map((s) => {
      const coords = s.points.map((pt) => ({ x: xOf(pt.timestamp), y: yOf(pt.rating) }));
      const linePath = buildSmoothPath(coords);
      const first = coords[0];
      const last = coords[coords.length - 1];
      const baseY = (pad.top + plotH).toFixed(1);
      const areaPath =
        coords.length > 1
          ? `${linePath} L ${last.x.toFixed(1)} ${baseY} L ${first.x.toFixed(1)} ${baseY} Z`
          : '';

      const dots =
        s.points.length <= 40
          ? coords
              .map(
                (c) =>
                  `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="2.7" fill="${s.color}" opacity="0.9" />`
              )
              .join('')
          : '';

      return `
        ${areaPath ? `<path d="${areaPath}" fill="url(#grad-${s.platform})" />` : ''}
        <path d="${linePath}" fill="none" stroke="${s.color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
        ${dots}
        <circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="5" fill="${s.color}" stroke="var(--bg-elevated)" stroke-width="2.2" />
      `;
    })
    .join('');

  container.innerHTML = `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Rating progression chart">
      <defs>${defsSvg}</defs>
      ${tierBands}
      ${gridSvg}
      ${xLabelsSvg}
      ${pathsSvg}
      <line id="chart-crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}"
        stroke="var(--text-muted)" stroke-opacity="0.45" stroke-dasharray="3 3" visibility="hidden" />
      <circle id="chart-focus-glow" cx="0" cy="0" r="10" fill="var(--accent)" fill-opacity="0.22" visibility="hidden" />
      <circle id="chart-focus-dot" cx="0" cy="0" r="5.5" fill="var(--accent)" stroke="var(--bg-elevated)" stroke-width="2.2" visibility="hidden" />
      <rect id="chart-hit-area" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" />
    </svg>
    <div id="chart-tooltip" class="chart-tooltip hidden"></div>
  `;

  const svg = container.querySelector('.chart-svg');
  const hitArea = container.querySelector('#chart-hit-area');
  const crosshair = container.querySelector('#chart-crosshair');
  const focusGlow = container.querySelector('#chart-focus-glow');
  const focusDot = container.querySelector('#chart-focus-dot');
  const tooltip = container.querySelector('#chart-tooltip');

  hitArea.addEventListener('mousemove', (event) => {
    const rect = svg.getBoundingClientRect();
    const scaleX = width / rect.width;
    const scaleY = height / rect.height;
    const mouseX = (event.clientX - rect.left) * scaleX;
    const mouseY = (event.clientY - rect.top) * scaleY;

    let closest = null;
    let minDist = Infinity;

    for (const pt of allPoints) {
      const px = xOf(pt.timestamp);
      const py = yOf(pt.rating);
      const dx = px - mouseX;
      const dy = (py - mouseY) * 0.45;
      const dist = dx * dx + dy * dy;
      if (dist < minDist) {
        minDist = dist;
        closest = pt;
      }
    }

    if (!closest) return;

    const cx = xOf(closest.timestamp);
    const cy = yOf(closest.rating);
    crosshair.setAttribute('x1', cx);
    crosshair.setAttribute('x2', cx);
    crosshair.setAttribute('visibility', 'visible');

    focusGlow.setAttribute('cx', cx);
    focusGlow.setAttribute('cy', cy);
    focusGlow.setAttribute('fill', closest.color);
    focusGlow.setAttribute('visibility', 'visible');

    focusDot.setAttribute('cx', cx);
    focusDot.setAttribute('cy', cy);
    focusDot.setAttribute('fill', closest.color);
    focusDot.setAttribute('visibility', 'visible');

    const deltaSign = closest.delta > 0 ? '+' : '';
    const deltaColor = closest.delta > 0 ? 'var(--success)' : closest.delta < 0 ? 'var(--danger)' : 'var(--text-muted)';

    tooltip.innerHTML = `
      <div class="chart-tooltip-title">${escapeHtml(closest.contestName)}</div>
      <div class="chart-tooltip-row">
        <span>${escapeHtml(closest.platformName)}</span>
        <strong>${closest.rating} <span style="color:${deltaColor};font-size:0.72rem;">(${deltaSign}${closest.delta})</span></strong>
      </div>
      <div class="chart-tooltip-row">
        <span>${escapeHtml(closest.date)}</span>
        <span>${closest.rank ? `Rank #${closest.rank}` : ''}</span>
      </div>
    `;
    tooltip.classList.remove('hidden');

    const tipX = Math.min(rect.width - 210, Math.max(8, event.clientX - rect.left + 14));
    const tipY = Math.max(8, event.clientY - rect.top - 78);
    tooltip.style.left = `${tipX}px`;
    tooltip.style.top = `${tipY}px`;
  });

  hitArea.addEventListener('mouseleave', () => {
    crosshair.setAttribute('visibility', 'hidden');
    focusGlow.setAttribute('visibility', 'hidden');
    focusDot.setAttribute('visibility', 'hidden');
    tooltip.classList.add('hidden');
  });
}

export function renderSolvedDonutChart(container, profiles) {
  const slices = Object.entries(profiles || {})
    .filter(([, p]) => typeof p.problemsSolved === 'number' && p.problemsSolved > 0)
    .map(([platform, p]) => ({
      platform,
      name: PLATFORM_META[platform]?.name || platform,
      color: PLATFORM_META[platform]?.color || '#6366f1',
      value: p.problemsSolved
    }))
    .sort((a, b) => b.value - a.value);

  if (slices.length === 0) {
    container.innerHTML = '';
    return;
  }

  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const size = 148;
  const cx = size / 2;
  const cy = size / 2;
  const r = 54;
  const circumference = 2 * Math.PI * r;
  let offset = 0;

  const segmentsSvg = slices
    .map((s) => {
      const pct = s.value / total;
      const dash = pct * circumference;
      const gap = circumference - dash;
      const seg = `
        <circle
          class="donut-segment"
          data-platform-name="${escapeHtml(s.name)}"
          data-platform-value="${s.value}"
          data-platform-pct="${Math.round(pct * 100)}"
          cx="${cx}" cy="${cy}" r="${r}"
          fill="none"
          stroke="${s.color}"
          stroke-width="15"
          stroke-dasharray="${dash.toFixed(2)} ${gap.toFixed(2)}"
          stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 ${cx} ${cy})"
        />
      `;
      offset += dash;
      return seg;
    })
    .join('');

  container.innerHTML = `
    <div class="donut-wrap">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" class="donut-svg">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--bg-subtle)" stroke-width="15" />
        ${segmentsSvg}
      </svg>
      <div class="donut-center">
        <strong id="donut-center-val">${formatNumber(total)}</strong>
        <span id="donut-center-label">Total Solved</span>
      </div>
    </div>
  `;

  const valEl = container.querySelector('#donut-center-val');
  const labelEl = container.querySelector('#donut-center-label');

  container.querySelectorAll('.donut-segment').forEach((seg) => {
    seg.addEventListener('mouseenter', () => {
      valEl.textContent = formatNumber(Number(seg.dataset.platformValue));
      labelEl.textContent = `${seg.dataset.platformName} (${seg.dataset.platformPct}%)`;
    });
    seg.addEventListener('mouseleave', () => {
      valEl.textContent = formatNumber(total);
      labelEl.textContent = 'Total Solved';
    });
  });
}

export function renderActivityHeatmap(container, profiles, bookmarks) {
  const countsByDay = new Map();
  const addActivity = (ts) => {
    if (!Number.isFinite(ts)) return;
    const key = new Date(ts).toISOString().slice(0, 10);
    countsByDay.set(key, (countsByDay.get(key) || 0) + 1);
  };

  for (const p of Object.values(profiles || {})) {
    for (const h of p.ratingHistory || []) addActivity(h.timestamp);
    for (const a of p.recentActivity || []) addActivity(a.timestamp);
  }
  for (const prob of bookmarks?.problems || []) {
    addActivity(Date.parse(prob.updatedAt || prob.createdAt));
  }

  const weeks = 18;
  const days = weeks * 7;
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const startDate = new Date(today.getTime() - (days - 1) * 86400 * 1000);

  const cellSize = 13;
  const gap = 4;
  const svgW = weeks * (cellSize + gap);
  const svgH = 7 * (cellSize + gap);

  let cellsSvg = '';
  let totalEvents = 0;

  for (let i = 0; i < days; i++) {
    const d = new Date(startDate.getTime() + i * 86400 * 1000);
    const key = d.toISOString().slice(0, 10);
    const count = countsByDay.get(key) || 0;
    totalEvents += count;

    const col = Math.floor(i / 7);
    const row = i % 7;
    const x = col * (cellSize + gap);
    const y = row * (cellSize + gap);

    const level = count === 0 ? 0 : count === 1 ? 1 : count === 2 ? 2 : count <= 4 ? 3 : 4;
    cellsSvg += `
      <rect
        class="heatmap-cell level-${level}"
        x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="3"
        data-date="${key}" data-count="${count}"
      />
    `;
  }

  container.innerHTML = `
    <div class="heatmap-header-meta">
      <span><strong>${totalEvents}</strong> tracked contest &amp; practice events in the last ${weeks} weeks</span>
      <div class="heatmap-legend">
        <span>Less</span>
        <span class="heatmap-swatch level-0"></span>
        <span class="heatmap-swatch level-1"></span>
        <span class="heatmap-swatch level-2"></span>
        <span class="heatmap-swatch level-3"></span>
        <span class="heatmap-swatch level-4"></span>
        <span>More</span>
      </div>
    </div>
    <div class="heatmap-scroll">
      <svg width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="18-week activity heatmap">
        ${cellsSvg}
      </svg>
    </div>
    <div id="heatmap-hover-info" class="heatmap-hover-info">Hover any cell to inspect date activity</div>
  `;

  const infoEl = container.querySelector('#heatmap-hover-info');
  container.querySelectorAll('.heatmap-cell').forEach((cell) => {
    cell.addEventListener('mouseenter', () => {
      const c = Number(cell.dataset.count);
      infoEl.textContent = `${cell.dataset.date}: ${c} event${c === 1 ? '' : 's'}`;
    });
  });
}
