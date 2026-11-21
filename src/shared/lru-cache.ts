interface CacheEntry<V> {
  value: V
  expiresAt: number
}

export class LruCache<K, V> {
  private readonly capacity: number
  private readonly defaultTtlMs: number
  private readonly entries = new Map<K, CacheEntry<V>>()

  constructor(capacity = 1000, defaultTtlMs = 60_000) {
    this.capacity = capacity
    this.defaultTtlMs = defaultTtlMs
  }

  get(key: K): V | undefined {
    const entry = this.entries.get(key)
    if (!entry) {
      return undefined
    }
    if (Date.now() > entry.expiresAt) {
      this.entries.delete(key)
      return undefined
    }
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry.value
  }

  set(key: K, value: V, ttlMs?: number): void {
    if (this.entries.has(key)) {
      this.entries.delete(key)
    } else if (this.entries.size >= this.capacity) {
      const oldestKey = this.entries.keys().next().value
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey)
      }
    }
    const expiresAt = Date.now() + (ttlMs ?? this.defaultTtlMs)
    this.entries.set(key, { value, expiresAt })
  }

  delete(key: K): boolean {
    return this.entries.delete(key)
  }

  clear(): void {
    this.entries.clear()
  }

  get size(): number {
    return this.entries.size
  }
}
