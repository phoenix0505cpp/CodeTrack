export const PLATFORM_META = {
  codeforces: { name: 'Codeforces', short: 'CF', color: '#3b82f6' },
  leetcode: { name: 'LeetCode', short: 'LC', color: '#f59e0b' },
  codechef: { name: 'CodeChef', short: 'CC', color: '#a855f7' },
  atcoder: { name: 'AtCoder', short: 'AC', color: '#10b981' },
  other: { name: 'Other', short: 'OT', color: '#64748b' }
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDuration(seconds) {
  const totalMinutes = Math.round(Number(seconds || 0) / 60);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const mins = totalMinutes % 60;

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0 && mins > 0) return `${hours}h ${String(mins).padStart(2, '0')}m`;
  if (hours > 0) return `${hours}h`;
  return `${mins}m`;
}

export function formatCountdown(targetMs, nowMs = Date.now()) {
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  if (diffSec === 0) return '00:00:00';

  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const seconds = diffSec % 60;

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');

  if (days > 0) {
    return `${days}d ${hh}h ${mm}m ${ss}s`;
  }
  return `${hh}:${mm}:${ss}`;
}

export function formatLocalDateTime(isoOrMs) {
  if (!isoOrMs) return 'TBA';
  const date = new Date(isoOrMs);
  if (Number.isNaN(date.getTime())) return 'TBA';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function formatNumber(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return Number(val).toLocaleString();
}
