/**
 * Small localStorage cache for remote catalog answers (browse list, searches,
 * ISBN lookups). Keeps the search screen instant on repeat visits and lets a
 * stale answer stand in when the network is unavailable.
 */

const PREFIX = 'bookshelf:catalog:'
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000

interface CacheEntry<T> {
  savedAt: number
  data: T
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function readEntry<T>(key: string): CacheEntry<T> | null {
  const store = storage()
  if (!store) return null
  try {
    const raw = store.getItem(PREFIX + key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<CacheEntry<T>>
    if (typeof parsed.savedAt !== 'number' || !('data' in parsed)) return null
    return parsed as CacheEntry<T>
  } catch {
    return null
  }
}

function writeEntry<T>(key: string, data: T): void {
  const store = storage()
  if (!store) return
  try {
    store.setItem(PREFIX + key, JSON.stringify({ savedAt: Date.now(), data }))
  } catch {
    // Quota or a locked-down WebView: caching is best-effort.
  }
}

/**
 * Returns a fresh cached value without touching the network; otherwise loads,
 * stores a non-empty result, and falls back to stale cached data when loading
 * fails or yields nothing.
 */
export async function cachedCatalog<T>(
  key: string,
  load: () => Promise<T>,
  isEmpty: (value: T) => boolean,
  ttlMs = DEFAULT_TTL_MS,
): Promise<T> {
  const entry = readEntry<T>(key)
  if (entry && Date.now() - entry.savedAt <= ttlMs) return entry.data
  const fresh = await load()
  if (!isEmpty(fresh)) {
    writeEntry(key, fresh)
    return fresh
  }
  return entry ? entry.data : fresh
}
