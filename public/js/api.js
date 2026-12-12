async function request(url, options = {}) {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload.error || `Request failed (${res.status})`);
  }
  return payload;
}

export const api = {
  getContests({ refresh = false } = {}) {
    return request(`/api/contests${refresh ? '?refresh=1' : ''}`);
  },

  fetchProfiles(handles, { refresh = false, saveHandles = true } = {}) {
    return request('/api/profiles', {
      method: 'POST',
      body: JSON.stringify({ handles, refresh, saveHandles })
    });
  },

  getHandles() {
    return request('/api/handles');
  },

  getBookmarks() {
    return request('/api/bookmarks');
  },

  bookmarkContest(contest) {
    return request('/api/bookmarks/contests', {
      method: 'POST',
      body: JSON.stringify(contest)
    });
  },

  removeBookmarkedContest(id) {
    return request(`/api/bookmarks/contests/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },

  addProblem(problem) {
    return request('/api/bookmarks/problems', {
      method: 'POST',
      body: JSON.stringify(problem)
    });
  },

  updateProblem(id, patch) {
    return request(`/api/bookmarks/problems/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch)
    });
  },

  removeProblem(id) {
    return request(`/api/bookmarks/problems/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  }
};
