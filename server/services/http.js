const DEFAULT_HEADERS = {
  'User-Agent': 'CodeTrack-CP-Aggregator/1.0 (+https://localhost)',
  'Accept-Language': 'en-US,en;q=0.9'
};

export async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        ...DEFAULT_HEADERS,
        ...(options.headers || {})
      },
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
    }

    return response;
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(`Request timed out after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson(url, options = {}, timeoutMs = 10000) {
  const response = await fetchWithTimeout(
    url,
    {
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.headers || {})
      }
    },
    timeoutMs
  );
  return response.json();
}

export async function fetchText(url, options = {}, timeoutMs = 10000) {
  const response = await fetchWithTimeout(
    url,
    {
      ...options,
      headers: {
        Accept: 'text/html,application/xhtml+xml,text/plain,*/*',
        ...(options.headers || {})
      }
    },
    timeoutMs
  );
  return response.text();
}
