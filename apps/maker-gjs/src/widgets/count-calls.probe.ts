/** Every call of `name` on `owner` is counted in `counts` under `word`, until the answer is called. */
export function countCalls(owner: object, name: string, word: string, counts: Record<string, number>): () => void {
  const own = Object.getOwnPropertyDescriptor(owner, name)
  const real = (owner as Record<string, (...args: unknown[]) => unknown>)[name]
  counts[word] = 0
  const value = function (this: unknown, ...args: unknown[]) {
    counts[word]++
    return real.apply(this, args)
  }
  Object.defineProperty(owner, name, { configurable: true, writable: true, value })
  return () => {
    Reflect.deleteProperty(owner, name)
    if (own) Object.defineProperty(owner, name, own)
  }
}
