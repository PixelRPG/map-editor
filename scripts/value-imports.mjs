import { readFileSync } from 'node:fs'

/** What a file imports or passes on, for the guards that follow the way from one file to the next. */
const IMPORT = /^(?:import|export)\s+(?!type\s)(?:([^;'"]*?)\sfrom\s+)?['"]([^'"]+)['"]/gm

const withoutComments = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

/** `{ type A, type B }`: nothing of it is there when the code runs. */
const isOnlyTypes = (names) =>
  /^\{[^}]*\}$/.test(names) &&
  names
    .slice(1, -1)
    .split(',')
    .every((name) => name.trim() === '' || name.trim().startsWith('type '))

const known = new Map()

/** The specifiers `file` needs when it runs, as they are written; types are gone by then. */
export function importsOf(file) {
  const found =
    known.get(file) ??
    (/\.m?ts$/.test(file) ? [...withoutComments(readFileSync(file, 'utf8')).matchAll(IMPORT)] : [])
      .filter(([, names]) => !names || !isOnlyTypes(names.trim()))
      .map(([, , specifier]) => specifier)
  known.set(file, found)
  return found
}
