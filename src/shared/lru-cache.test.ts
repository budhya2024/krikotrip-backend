import { describe, expect, it } from 'bun:test'
import { LruCache } from './lru-cache'

describe('LruCache', () => {
  it('stores and retrieves cached values', () => {
    const cache = new LruCache<string, number>(10, 5000)
    cache.set('a', 1)
    cache.set('b', 2)

    expect(cache.get('a')).toBe(1)
    expect(cache.get('b')).toBe(2)
    expect(cache.get('c')).toBeUndefined()
    expect(cache.size).toBe(2)
  })

  it('evicts oldest entries when capacity is exceeded', () => {
    const cache = new LruCache<string, number>(2, 5000)
    cache.set('a', 1)
    cache.set('b', 2)
    cache.get('a')
    cache.set('c', 3)

    expect(cache.get('a')).toBe(1)
    expect(cache.get('b')).toBeUndefined()
    expect(cache.get('c')).toBe(3)
    expect(cache.size).toBe(2)
  })

  it('expires entries past their ttl', async () => {
    const cache = new LruCache<string, string>(10, 20)
    cache.set('key', 'value')

    expect(cache.get('key')).toBe('value')
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(cache.get('key')).toBeUndefined()
  })

  it('deletes and clears entries', () => {
    const cache = new LruCache<string, number>(5, 5000)
    cache.set('a', 1)
    cache.set('b', 2)

    expect(cache.delete('a')).toBe(true)
    expect(cache.delete('nonexistent')).toBe(false)
    expect(cache.get('a')).toBeUndefined()
    expect(cache.size).toBe(1)

    cache.clear()
    expect(cache.size).toBe(0)
    expect(cache.get('b')).toBeUndefined()
  })
})
