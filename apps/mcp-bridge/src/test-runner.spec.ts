/** `scripts/run-test-parts.mjs`, which runs this suite. It lives here because this package's suites have Node. */

import { spawn } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
): Promise<{ code: number | null; said: string }> {
  const runner = resolve('../../scripts/run-test-parts.mjs')
  const child = spawn('node', [runner, 'node'], {
    cwd: folder,
    env: { ...process.env, ...env, PATH: `${folder}${delimiter}${process.env.PATH}` },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  let said = ''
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
  })
}
