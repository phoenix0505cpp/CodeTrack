# CodeTrack — Competitive Programming Contest Tracker & Profile Aggregator

**Live Demo:** https://codetrack-gng5.onrender.com

A full-stack competitive programming contest calendar, multi-platform profile aggregator, and practice bookmark tracker inspired by Codolio.

## Features

- **Upcoming & Live Contest Calendar**: Aggregates live and upcoming contests from Codeforces, LeetCode, CodeChef, and AtCoder with 1-second live countdown timers, platform/status filters, search, and direct contest links.
- **Unified Programmer Dashboard**: Enter handles across Codeforces, LeetCode, CodeChef, and AtCoder to view total problems solved, highest current & peak ratings, an interactive multi-platform rating progression SVG chart, solved breakdown, top tags, and recent accepted submissions.
- **Problem & Contest Bookmarking**: Bookmark upcoming contests and save practice problems (with platform, difficulty, tags, status cycling `Todo -> Solved -> Review`, and notes) persisted locally in `data/store.json`.
- **Dark / Light Theme**: Responsive dashboard UI with theme persistence.
- **Express Backend Proxy & TTL Cache**: Proxies platform APIs with 5-minute TTL caching and stale-while-error fallback to avoid CORS issues and rate limits.

## Getting Started

```bash
npm install
npm start
```

Open `http://localhost:3000` in your browser.

For development with auto-reload:

```bash
npm run dev
```

Run tests:

```bash
npm test
```

## API Endpoints

- `GET /api/health` — Server health check
- `GET /api/contests` — Aggregated live & upcoming contests (`?platform=...&status=live|upcoming&refresh=1`)
- `POST /api/profiles` — Aggregated user stats across handles (`{ handles, refresh, saveHandles }`)
- `GET /api/handles` / `PUT /api/handles` — Read or save handles in local store
- `GET /api/bookmarks` — List bookmarked contests and saved practice problems
- `POST /api/bookmarks/contests` / `DELETE /api/bookmarks/contests/:id` — Manage contest bookmarks
- `POST /api/bookmarks/problems` / `PATCH /api/bookmarks/problems/:id` / `DELETE /api/bookmarks/problems/:id` — Manage saved practice problems
