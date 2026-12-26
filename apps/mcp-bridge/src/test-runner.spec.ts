/** `scripts/run-test-parts.mjs`, which runs this suite. It lives here because this package's suites have Node. */

import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { describe, expect, it } from '@gjsify/unit'

/** Stands in for `gjsify`: builds nothing, and fails every test run with a long list. */
const FAILING_GJSIFY = `#!/usr/bin/env node
if (process.argv[2] === 'test') {
  console.log('✖ [Node] failed tests')
  for (let i = 1; i <= 20000; i++) console.log('  ✖ failure ' + i)
  process.exitCode = 1
}
`

/** One that is ended by its time limit, with the limit it was given. */
const SLOW_GJSIFY = `#!/usr/bin/env node
if (process.argv[2] === 'test') {
  console.log('  ✔ first  (12.5ms)')
  console.log('  ✔ second  (1.20s)')
  console.log('⏱ Timeout: "entire test run" exceeded ' + process.env.GJSIFY_RUN_TIMEOUT + 'ms')
  console.log('✖ [Node] failed test')
  process.exitCode = 1
}
`

/**
 * In a package called "red" the bundle for node cannot be built, and everything
 * is written down in the order it happens. "slow" is built once "quick" has been tested.
 */
const NOTING_GJSIFY = `#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync } = require('node:fs')
const name = require('node:path').basename(process.cwd())
const note = (what) => appendFileSync('../notes', name + ' ' + what + '\\n')
const notes = () => (existsSync('../notes') ? readFileSync('../notes', 'utf8') : '')
if (process.argv[2] === 'test') {
  note('tested ' + process.env.PIXELRPG_TEST_PART)
  console.log('✔ [Node] 3 tests passed')
} else if (name === 'red') {
  console.log('no such file: gone.ts')
  process.exitCode = 1
} else if (name === 'slow') {
  const end = Date.now() + 20000
  const look = () => (notes().includes('quick tested') || Date.now() > end ? note('built') : setTimeout(look, 10))
  look()
} else note('built')
`

/** Runs `run` in a package with one part and this stand-in. */
async function inPackageWith(gjsify: string, run: (folder: string) => Promise<void>): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), 'test-parts-'))
  try {
    mkdirSync(join(folder, 'src'))
    writeFileSync(join(folder, 'src', 'test.mts'), 'const PARTS = {\n  only: {\n    someSuite,\n  },\n}\n')
    writeFileSync(join(folder, 'gjsify'), gjsify)
    chmodSync(join(folder, 'gjsify'), 0o755)
    await run(folder)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** Everything the runner says to a reader who starts listening after `wait` milliseconds. */
function saidTo(
  wait: number,
  folder: string,
  env: Record<string, string> = {},
  packages: string[] = [],
): Promise<{ code: number | null; said: string }> {
  const runner = resolve('../../scripts/run-test-parts.mjs')
  const child = spawn('node', [runner, 'node', ...packages], {
    cwd: folder,
    env: { ...process.env, ...env, PATH: `${folder}${delimiter}${process.env.PATH}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let said = ''
  child.stderr?.on('data', (chunk) => (said += chunk))
  const listen = () => child.stdout?.on('data', (chunk) => (said += chunk))
  // A short run would be over before a timer.
  if (wait > 0) setTimeout(listen, wait)
  else listen()
  return new Promise((done) => child.on('close', (code) => done({ code, said })))
}

export default async () => {
  await describe('the runner of the test parts', async () => {
    await it('loses no line of a long failure list into a slow pipe', async () => {
      await inPackageWith(FAILING_GJSIFY, async (folder) => {
        const { code, said } = await saidTo(1500, folder)
        expect(code).toBe(1)
        expect(said).toContain('✖ failure 20000\n')
        expect(said).toContain('✗ 1 of 1 parts failed')
      })
    })

    await it('says of a part over its time limit how far it got, and still fails', async () => {
      await inPackageWith(SLOW_GJSIFY, async (folder) => {
        const { code, said } = await saidTo(0, folder, { GJSIFY_RUN_TIMEOUT: '7000' })
        expect(code).toBe(1)
        expect(said).toContain('ran out of time after 7 s, 2 tests done, 0 of them failed')
      })
    })

    await it('tests one package while the next is still built, and names a red bundle at the top of the run', async () => {
      await inPackageWith(NOTING_GJSIFY, async (folder) => {
        for (const name of ['slow', 'quick', 'red']) {
          mkdirSync(join(folder, name, 'src'), { recursive: true })
          writeFileSync(join(folder, name, 'src', 'test.mts'), 'const PARTS = {\n  only: { someSuite },\n}\n')
        }
        // Where a machine has room for one process, "slow" would wait for "quick" for ever.
        const { code, said } = await saidTo(0, folder, { GITHUB_ACTIONS: 'true', PIXELRPG_SIDE_BY_SIDE: '2' }, [
          'slow',
          'quick',
          'red',
        ])
        expect(readFileSync(join(folder, 'notes'), 'utf8')).toBe(
          'quick built\nquick tested only\nslow built\nslow tested only\n',
        )
        expect(code).toBe(1)
        expect(said).toContain('✔ slow: node only: 3 passed, 0 ignored')
        expect(said).toContain('::error title=red%3A node bundle::no such file: gone.ts')
        expect(said).toContain('✗ 1 of 3 parts failed')
      })
    })

    await it('stops when another run is in the folder, and not when that one is long gone', async () => {
      await inPackageWith(NOTING_GJSIFY, async (folder) => {
        const lock = join(folder, 'dist', 'test-bundles', 'run.lock')
        mkdirSync(join(folder, 'dist', 'test-bundles'), { recursive: true })
        writeFileSync(lock, String(process.pid))
        const second = await saidTo(0, folder)
        expect(second.code).toBe(1)
        expect(second.said).toContain(`Another test run (process ${process.pid}) is using`)
        expect(readFileSync(lock, 'utf8')).toBe(String(process.pid))

        const gone = spawn('node', ['-e', ''])
        await new Promise((done) => gone.on('close', done))
        writeFileSync(lock, String(gone.pid))
        const next = await saidTo(0, folder)
        expect(next.code).toBe(0)
        expect(next.said).toContain('✔ node only: 3 passed, 0 ignored')
        expect(existsSync(lock)).toBe(false)
      })
    })
  })
}
