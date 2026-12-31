/**
 * The parts of Node that a game is packed with, which gjsify has for GJS.
 * Declared by hand because this package runs in GJS: `@types/node` would offer
 * every Node API to all of `src`.
 */
declare module 'node:crypto' {
  interface Hash {
    update(content: string | Uint8Array): Hash
    digest(as: 'hex'): string
  }
  export function createHash(kind: 'sha256'): Hash
}

declare module 'node:zlib' {
  export function gzipSync(content: string | Uint8Array): Uint8Array
  export function gunzipSync(content: Uint8Array, options?: { maxOutputLength?: number }): Uint8Array
}
