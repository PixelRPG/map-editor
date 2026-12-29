/**
 * Error subclass thrown when an operation exceeds its deadline.
 * Carries enough context for the user-facing toast to be descriptive
 * (operation name + URL) without leaking stack frames.
 */
export class CollabTimeoutError extends Error {
  public readonly operation: string
  public readonly timeoutMs: number
  public readonly url?: string
  constructor(operation: string, timeoutMs: number, url?: string) {
    const where = url ? ` (${url})` : ''
    super(`${operation} timed out after ${timeoutMs}ms${where}`)
    this.name = 'CollabTimeoutError'
    this.operation = operation
    this.timeoutMs = timeoutMs
    this.url = url
  }
}

/**
 * Race a promise against a deadline. On timeout, rejects with a
 * {@link CollabTimeoutError}; otherwise resolves/rejects exactly as
 * the input promise does. The underlying timer is always cleared so
 * the event loop can drain.
 *
 * `operation` is the human-readable verb used in the timeout
 * message (e.g. `'LAN signalling connect'`).
 */
export function withTimeout<T>(operation: string, timeoutMs: number, promise: Promise<T>, url?: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new CollabTimeoutError(operation, timeoutMs, url))
    }, timeoutMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}
