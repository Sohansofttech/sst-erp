/**
 * Lightweight zero-dependency bounded Map/Set helpers for process-local caches.
 * Prevents unbounded memory growth under multi-tenant traffic while preserving
 * strict TTL invalidation semantics.
 */

export function setBoundedMap<K, V>(
  map: Map<K, V>,
  key: K,
  value: V,
  maxEntries: number,
  isExpired?: (value: V, now: number) => boolean
): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxEntries) {
    if (isExpired) {
      const now = Date.now();
      for (const [k, v] of map) {
        if (isExpired(v, now)) {
          map.delete(k);
        }
      }
    }
    while (map.size >= maxEntries) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }
  map.set(key, value);
}

export function addBoundedSet<T>(
  set: Set<T>,
  value: T,
  maxEntries: number
): void {
  if (set.has(value)) {
    set.delete(value);
  } else {
    while (set.size >= maxEntries) {
      const oldestValue = set.values().next().value;
      if (oldestValue === undefined) break;
      set.delete(oldestValue);
    }
  }
  set.add(value);
}
