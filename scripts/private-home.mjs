/**
 * Throwaway user directories for a script that starts the maker: the Node
 * twin of `private_home.py`, which says why.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** How the folder of every throwaway home begins: only in such a one `tidy-home.mjs` takes anything away. */
export const HOME_NAME = 'pixelrpg-home-'

/** `env` with its own XDG and temp directories, removed when this process ends. */
export function privateEnv(env) {
  const root = mkdtempSync(join(tmpdir(), HOME_NAME))
  process.on('exit', () => rmSync(root, { recursive: true, force: true }))
  // A signal's default action would skip the exit handler.
  process.once('SIGHUP', () => process.exit(129))
  process.once('SIGINT', () => process.exit(130))
  process.once('SIGTERM', () => process.exit(143))
  const dirs = { TMPDIR: join(root, 'tmp') }
  mkdirSync(dirs.TMPDIR)
  for (const kind of ['DATA', 'CONFIG', 'STATE', 'CACHE']) {
    dirs[`XDG_${kind}_HOME`] = join(root, kind.toLowerCase())
    mkdirSync(dirs[`XDG_${kind}_HOME`])
  }
  // Without this a new project would still land in the real Documents folder.
  writeFileSync(join(dirs.XDG_CONFIG_HOME, 'user-dirs.dirs'), `XDG_DOCUMENTS_DIR="${join(root, 'documents')}"\n`)
  // dconf writes through a daemon that ignores XDG_CONFIG_HOME.
  return { ...env, ...dirs, GSETTINGS_BACKEND: 'memory' }
}
