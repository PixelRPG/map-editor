/**
 * The parts of Node a spec reads the shipped pictures with. Declared by hand
 * because this package runs in GJS: `@types/node` would offer every Node API
 * to all of `src`.
 */
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array
  export function readdirSync(path: string): string[]
}

declare module 'node:zlib' {
  export function inflateSync(data: Uint8Array): Uint8Array
}
