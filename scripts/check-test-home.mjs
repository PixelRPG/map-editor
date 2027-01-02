#!/usr/bin/env node
/**
 * No test writes into the app data of who runs it.
 *
 * Test runs started by hand once filled the "recently opened" list of a real
 * maker with our worktrees. The runners gave their parts a home of their own,
 * everything beside them did not.
 *
 * This guard runs, in each package, a spec that knows nothing of homes, through
 * an entry like that of every test (`specs.mjs`). It has no XDG folders and a
 * `HOME` and a temp folder made for this check, and it writes into every folder
 * a test could reach. It fails (exit 1) when anything lies in one of the two
 * afterwards (every second run is red, which must not matter), or when the entry does not import `needs-test-home`.
 * The spec is in the part twice: the second time it must find nothing that the app keeps (`tidy-home.mjs`).
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { writeEntry } from './specs.mjs'
import { runJobs } from './test-parts.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGES = [
  'packages/drawing',
  'packages/engine',
  'packages/gjs',
  'packages/home-line',
  'apps/maker-gjs',
  'apps/game-browser',
  'apps/signalling-server',
]
const OUT = 'dist/test-home'
const problems = []

const SPEC = `import Gio from 'gi://Gio?version=2.0'
import GLib from 'gi://GLib?version=2.0'
import { describe, expect, it } from '@gjsify/unit'

const folders = {
  data: GLib.get_user_data_dir(),
  config: GLib.get_user_config_dir(),
  cache: GLib.get_user_cache_dir(),
  state: GLib.get_user_state_dir(),
  temp: GLib.get_tmp_dir(),
  documents: GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOCUMENTS) ?? GLib.get_home_dir(),
}
const ofTheApp = [folders.data + '/pixelrpg', folders.data + '/pixelrpg-maker', folders.data + '/Trash',
  folders.state + '/pixelrpg-maker', folders.cache + '/pixelrpg-maker', folders.documents]
export default async () => {
  await describe('home', async () => {
    await it('finds nothing that the app kept in the spec before', async () => {
      expect(ofTheApp.filter((folder) => GLib.file_test(folder, GLib.FileTest.EXISTS))).toStrictEqual([])
    })
    await it('writes everywhere', async () => {
      for (const folder of [...Object.values(folders), ...ofTheApp]) {
        GLib.mkdir_with_parents(folder, 0o755)
        GLib.file_set_contents(folder + '/left-by-a-test', 'x')
      }
      const settings = Gio.SettingsBackend.get_default().constructor.$gtype.name
      console.log('FOLDERS ' + JSON.stringify({ ...folders, settings }))
      expect(GLib.getenv('CHECK_RED')).toBe(null)
    })
  })
}
`

function runEntry(dir, env) {
  return new Promise((resolve) => {
    const args = ['test', '--runtime', 'gjs', '--entry', `${OUT}/entry.mts`, '--outdir', OUT]
    const child = spawn('gjsify', args, { cwd: dir, env })
    let output = ''
    const add = (chunk) => {
      output += chunk
    }
    child.stdout.on('data', add)
    child.stderr.on('data', add)
    child.on('error', (error) => resolve({ status: error.message, output }))
    child.on('close', (status) => resolve({ status, output: stripVTControlCharacters(output) }))
  })
}

/** Files below `folder`, without what the CLI itself keeps in its cache. */
const filesIn = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .filter((path) => !path.startsWith(join('.cache', 'gjsify')))

async function check(name, scratch, isRed) {
  const dir = join(ROOT, name)
  const home = join(scratch, name, 'home')
  const temp = join(scratch, name, 'tmp')
  for (const folder of [home, temp, join(dir, OUT)]) mkdirSync(folder, { recursive: true })
  const specs = ['home', 'home-again'].map((spec) => `${OUT}/${spec}.spec.ts`)
  for (const spec of specs) writeFileSync(join(dir, spec), SPEC)
  const entry = writeEntry(dir, `${OUT}/entry.mts`, 'gjs', new Map([['1', specs]]))
  if (!/^import '@pixelrpg\/(?:drawing|engine)\/needs-test-home'$/m.test(readFileSync(join(dir, entry), 'utf8')))
    problems.push(`${name}: the entry of its tests does not import needs-test-home from @pixelrpg/engine or drawing`)

  const env = { ...process.env, HOME: home, TMPDIR: temp }
  for (const kind of ['DATA', 'CONFIG', 'CACHE', 'STATE']) delete env[`XDG_${kind}_HOME`]
  delete env.PIXELRPG_TEST_HOME
  delete env.GSETTINGS_BACKEND
  if (isRed) env.CHECK_RED = '1'
  const { status, output } = await runEntry(dir, env)
  rmSync(join(dir, OUT), { recursive: true, force: true })

  const said = /^.*?FOLDERS (\{.*\})/m.exec(output)?.[1]
  if (!said || (status === 0) === isRed) {
    problems.push(`${name}: the spec did not run as expected (${status}):\n${output.split('\n').slice(-25).join('\n')}`)
    return
  }
  const { settings } = JSON.parse(said)
  if (settings !== 'GMemorySettingsBackend') problems.push(`${name}: a test reaches the real settings (${settings})`)
  for (const file of filesIn(home)) problems.push(`${name}: a test wrote ~/${file}`)
  for (const entry of readdirSync(temp))
    problems.push(`${name}: ${entry} is still in the temp folder after a ${isRed ? 'red' : 'green'} run`)
}

const scratch = mkdtempSync(join(tmpdir(), 'check-test-home-'))
try {
  await runJobs([...PACKAGES.entries()], ([index, name]) => check(name, scratch, index % 2 === 1), 2)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`✗ ${problem}`)
  console.error(
    "\nEach package needs `import '../../scripts/test-home.mjs'` in its gjsify.config.js; that file says why.",
  )
  process.exit(1)
}
console.log(`✓ Tests of ${PACKAGES.length} packages write into a throwaway home, also from a run of one spec`)
