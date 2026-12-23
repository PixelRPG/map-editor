/**
 * The part of `node:fs` a spec reads the example projects with. Declared by
 * hand because the engine also runs in a browser: `@types/node` would offer
 * every Node API to all of `src`.
 */
declare module 'node:fs' {
  export function existsSync(path: string): boolean
  export function readdirSync(path: string): string[]
  export function readFileSync(path: string, encoding: 'utf8'): string
}
