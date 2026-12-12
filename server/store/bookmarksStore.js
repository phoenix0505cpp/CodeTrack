import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const DEFAULT_STORE = {
  contests: [],
  problems: [],
  handles: {
    codeforces: '',
    leetcode: '',
    codechef: '',
    atcoder: ''
  }
};

const VALID_PLATFORMS = new Set(['codeforces', 'leetcode', 'codechef', 'atcoder', 'other']);
const VALID_PROBLEM_STATUS = new Set(['todo', 'solved', 'review']);

export class BookmarksStore {
  constructor(filePath = path.resolve(process.cwd(), 'data', 'store.json')) {
    this.filePath = filePath;
    this.writeQueue = Promise.resolve();
  }

  async ensureLoaded() {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        contests: Array.isArray(parsed.contests) ? parsed.contests : [],
        problems: Array.isArray(parsed.problems) ? parsed.problems : [],
        handles: {
          ...DEFAULT_STORE.handles,
          ...(parsed.handles && typeof parsed.handles === 'object' ? parsed.handles : {})
        }
      };
    } catch (err) {
      if (err.code === 'ENOENT') {
        await this.persist(structuredClone(DEFAULT_STORE));
        return structuredClone(DEFAULT_STORE);
      }
      throw err;
    }
  }

  async persist(data) {
    const dir = path.dirname(this.filePath);
    await mkdir(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    await rename(tmpPath, this.filePath);
  }

  enqueue(mutator) {
    const run = this.writeQueue.then(async () => {
      const data = await this.ensureLoaded();
      const result = await mutator(data);
      await this.persist(data);
      return result;
    });
    this.writeQueue = run.catch(() => {});
    return run;
  }

  async getAll() {
    return this.ensureLoaded();
  }

  async getHandles() {
    const data = await this.ensureLoaded();
    return data.handles;
  }

  async saveHandles(handles = {}) {
    return this.enqueue((data) => {
      const next = { ...data.handles };
      for (const key of ['codeforces', 'leetcode', 'codechef', 'atcoder']) {
        if (typeof handles[key] === 'string') {
          next[key] = handles[key].trim();
        }
      }
      data.handles = next;
      return data.handles;
    });
  }

  async listBookmarkedContests() {
    const data = await this.ensureLoaded();
    return data.contests;
  }

  async bookmarkContest(contest) {
    if (!contest?.id || !contest?.name || !contest?.url || !contest?.platform) {
      throw new Error('Contest bookmark requires id, platform, name, and url');
    }

    return this.enqueue((data) => {
      const existing = data.contests.find((c) => c.id === contest.id);
      if (existing) {
        return { item: existing, created: false };
      }

      const entry = {
        id: String(contest.id),
        platform: String(contest.platform),
        name: String(contest.name),
        url: String(contest.url),
        startTime: contest.startTime || null,
        endTime: contest.endTime || null,
        durationSeconds: Number(contest.durationSeconds) || 0,
        bookmarkedAt: new Date().toISOString()
      };

      data.contests.unshift(entry);
      return { item: entry, created: true };
    });
  }

  async removeBookmarkedContest(id) {
    return this.enqueue((data) => {
      const index = data.contests.findIndex((c) => c.id === id);
      if (index === -1) return false;
      data.contests.splice(index, 1);
      return true;
    });
  }

  async listProblems() {
    const data = await this.ensureLoaded();
    return data.problems;
  }

  async addProblem(input) {
    const title = typeof input?.title === 'string' ? input.title.trim() : '';
    const url = typeof input?.url === 'string' ? input.url.trim() : '';
    const platform = VALID_PLATFORMS.has(input?.platform) ? input.platform : 'other';
    const status = VALID_PROBLEM_STATUS.has(input?.status) ? input.status : 'todo';

    if (!title) {
      throw new Error('Problem title is required');
    }

    const tags = Array.isArray(input?.tags)
      ? input.tags.map((t) => String(t).trim()).filter(Boolean)
      : typeof input?.tags === 'string'
        ? input.tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        : [];

    return this.enqueue((data) => {
      const now = new Date().toISOString();
      const entry = {
        id: `prob-${crypto.randomUUID().slice(0, 8)}`,
        title,
        platform,
        url,
        difficulty: typeof input?.difficulty === 'string' ? input.difficulty.trim() : 'Medium',
        tags,
        status,
        notes: typeof input?.notes === 'string' ? input.notes.trim() : '',
        createdAt: now,
        updatedAt: now
      };
      data.problems.unshift(entry);
      return entry;
    });
  }

  async updateProblem(id, patch) {
    return this.enqueue((data) => {
      const problem = data.problems.find((p) => p.id === id);
      if (!problem) return null;

      if (typeof patch.title === 'string' && patch.title.trim()) {
        problem.title = patch.title.trim();
      }
      if (typeof patch.url === 'string') {
        problem.url = patch.url.trim();
      }
      if (VALID_PLATFORMS.has(patch.platform)) {
        problem.platform = patch.platform;
      }
      if (VALID_PROBLEM_STATUS.has(patch.status)) {
        problem.status = patch.status;
      }
      if (typeof patch.difficulty === 'string') {
        problem.difficulty = patch.difficulty.trim();
      }
      if (typeof patch.notes === 'string') {
        problem.notes = patch.notes.trim();
      }
      if (Array.isArray(patch.tags)) {
        problem.tags = patch.tags.map((t) => String(t).trim()).filter(Boolean);
      } else if (typeof patch.tags === 'string') {
        problem.tags = patch.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
      }

      problem.updatedAt = new Date().toISOString();
      return problem;
    });
  }

  async removeProblem(id) {
    return this.enqueue((data) => {
      const index = data.problems.findIndex((p) => p.id === id);
      if (index === -1) return false;
      data.problems.splice(index, 1);
      return true;
    });
  }
}
