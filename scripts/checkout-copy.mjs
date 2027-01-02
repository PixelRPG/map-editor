/** Copies of this checkout as it is now, committed or not, to change something in that nobody else should see. */
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, statSync, symlinkSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** In the container of CI the checkout belongs to another user, and git would not read it. */
const OWN = ['-c', `safe.directory=${resolve(ROOT)}`]

const filesOf = (...how) =>
  execFileSync('git', [...OWN, 'ls-files', '-z', '--exclude-standard', ...how], { cwd: ROOT, maxBuffer: 2 ** 28 })
    .toString()
    .split('\0')
    .filter((path) => path && existsSync(join(ROOT, path)))

/** Every file of this checkout that is not ignored, as a path from its root. A submodule is a folder here, and is left out. */
export const sourceFiles = () =>
  new Set(
    filesOf('--cached', '--others').filter((path) => statSync(join(ROOT, path), { throwIfNoEntry: false })?.isFile()),
  )

/** What is built or installed is only linked, but the packages of the workspace lead to the copy. */
function linkInto(copy, path) {
  const [from, at] = [join(ROOT, path), join(copy, path)]
  mkdirSync(dirname(at), { recursive: true })
  if (!['node_modules', 'dist'].includes(basename(path))) return symlinkSync(from, at)
  mkdirSync(at, { recursive: true })
  for (const name of readdirSync(from)) {
    if (name === '@pixelrpg') cpSync(join(from, name), join(at, name), { recursive: true, verbatimSymlinks: true })
    else symlinkSync(join(from, name), join(at, name))
  }
}

/** Copies the `sources` to the folder `into`, and links there what is built or installed. */
export function copyCheckout(into, sources) {
  for (const path of sources) {
    mkdirSync(dirname(join(into, path)), { recursive: true })
    copyFileSync(join(ROOT, path), join(into, path))
  }
  for (const path of filesOf('--others', '--ignored', '--directory')) linkInto(into, path.replace(/\/$/, ''))
  return into
}
