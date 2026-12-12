import { PLATFORM_META, escapeHtml } from './utils.js';

export function renderRatingChart(container, profiles, visiblePlatforms) {
  const series = [];

  for (const [platform, profile] of Object.entries(profiles || {})) {
    if (!visiblePlatforms.has(platform)) continue;
    const history = Array.isArray(profile?.ratingHistory) ? profile.ratingHistory : [];
    if (history.length === 0) continue;

    const sorted = [...history]
      .filter((p) => Number.isFinite(p.timestamp) && Number.isFinite(p.rating))
      .sort((a, b) => a.timestamp - b.timestamp);

    if (sorted.length > 0) {
      series.push({
        platform,
        color: PLATFORM_META[platform]?.color || '#6366f1',
        name: PLATFORM_META[platform]?.name || platform,
        points: sorted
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
  const rPad = Math.max(80, Math.round((maxR - minR) * 0.12));
  minR = Math.max(0, Math.floor((minR - rPad) / 100) * 100);
  maxR = Math.ceil((maxR + rPad) / 100) * 100;
  if (minR === maxR) maxR = minR + 200;

  const width = 760;
  const height = 290;
  const pad = { top: 18, right: 20, bottom: 32, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const xOf = (t) => pad.left + ((t - minT) / (maxT - minT)) * plotW;
  const yOf = (r) => pad.top + plotH - ((r - minR) / (maxR - minR)) * plotH;

  // Horizontal grid lines (5 steps)
  const yTicks = [];
  const stepCount = 4;
  for (let i = 0; i <= stepCount; i++) {
    const val = Math.round(minR + ((maxR - minR) * i) / stepCount);
    yTicks.push({ val, y: yOf(val) });
  }

  // X-axis date ticks (4 labels)
  const xTicks = [];
  for (let i = 0; i <= 3; i++) {
    const t = minT + ((maxT - minT) * i) / 3;
    const label = new Date(t).toLocaleDateString(undefined, {
      month: 'short',
      year: '2-digit'
    });
    xTicks.push({ label, x: xOf(t) });
  }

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

  const linesSvg = series
    .map((s) => {
      const coords = s.points.map((pt) => `${xOf(pt.timestamp).toFixed(1)},${yOf(pt.rating).toFixed(1)}`);
      const last = s.points[s.points.length - 1];
      const lx = xOf(last.timestamp).toFixed(1);
      const ly = yOf(last.rating).toFixed(1);

      const dots = s.points.length <= 45
        ? s.points
            .map(
              (pt) =>
                `<circle cx="${xOf(pt.timestamp).toFixed(1)}" cy="${yOf(pt.rating).toFixed(1)}" r="2.6" fill="${s.color}" opacity="0.85" />`
            )
            .join('')
        : '';

      return `
        <polyline fill="none" stroke="${s.color}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"
          points="${coords.join(' ')}" />
        ${dots}
        <circle cx="${lx}" cy="${ly}" r="4.5" fill="${s.color}" stroke="var(--bg-elevated)" stroke-width="2" />
      `;
    })
    .join('');

  container.innerHTML = `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Rating progression chart">
      ${gridSvg}
      ${xLabelsSvg}
      ${linesSvg}
      <line id="chart-crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}"
        stroke="var(--text-muted)" stroke-opacity="0.35" stroke-dasharray="3 3" visibility="hidden" />
      <circle id="chart-focus-dot" cx="0" cy="0" r="5.5" fill="var(--accent)" stroke="var(--bg-elevated)" stroke-width="2" visibility="hidden" />
      <rect id="chart-hit-area" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" />
    </svg>
    <div id="chart-tooltip" class="chart-tooltip hidden"></div>
  `;

  const svg = container.querySelector('.chart-svg');
  const hitArea = container.querySelector('#chart-hit-area');
  const crosshair = container.querySelector('#chart-crosshair');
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
      const dy = (py - mouseY) * 0.4;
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

    focusDot.setAttribute('cx', cx);
    focusDot.setAttribute('cy', cy);
    focusDot.setAttribute('fill', closest.color);
    focusDot.setAttribute('visibility', 'visible');

    tooltip.innerHTML = `
      <div class="chart-tooltip-title">${escapeHtml(closest.contestName)}</div>
      <div class="chart-tooltip-row">
        <span>${escapeHtml(closest.platformName)}</span>
        <strong>${closest.rating}</strong>
      </div>
      <div class="chart-tooltip-row">
        <span>${escapeHtml(closest.date)}</span>
        <span>${closest.rank ? `Rank #${closest.rank}` : ''}</span>
      </div>
    `;
    tooltip.classList.remove('hidden');

    const tipX = Math.min(rect.width - 190, Math.max(8, event.clientX - rect.left + 12));
    const tipY = Math.max(8, event.clientY - rect.top - 70);
    tooltip.style.left = `${tipX}px`;
    tooltip.style.top = `${tipY}px`;
  });

  hitArea.addEventListener('mouseleave', () => {
    crosshair.setAttribute('visibility', 'hidden');
    focusDot.setAttribute('visibility', 'hidden');
    tooltip.classList.add('hidden');
  });
}
