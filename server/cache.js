export class TtlCache {
  constructor(defaultTtlMs = 5 * 60 * 1000) {
    this.defaultTtlMs = defaultTtlMs;
    this.store = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      return null;
    }
    return entry.value;
  }

  getStale(key) {
    const entry = this.store.get(key);
    return entry ? entry.value : null;
  }

  getMeta(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    return {
      cachedAt: entry.cachedAt,
      expiresAt: entry.expiresAt,
      isExpired: Date.now() > entry.expiresAt
    };
  }

  set(key, value, ttlMs = this.defaultTtlMs) {
    const now = Date.now();
    this.store.set(key, {
      value,
      cachedAt: now,
      expiresAt: now + ttlMs
    });
    return value;
  }

  delete(key) {
    this.store.delete(key);
  }

  clear() {
    this.store.clear();
  }

  async getOrFetch(key, ttlMs, fetcher, { forceRefresh = false } = {}) {
    if (!forceRefresh) {
      const cached = this.get(key);
      if (cached !== null) {
        return { data: cached, cached: true, stale: false };
      }
    }

    try {
      const fresh = await fetcher();
      this.set(key, fresh, ttlMs);
      return { data: fresh, cached: false, stale: false };
    } catch (error) {
      const stale = this.getStale(key);
      if (stale !== null) {
        return { data: stale, cached: true, stale: true, error: error.message };
      }
      throw error;
    }
  }
}
