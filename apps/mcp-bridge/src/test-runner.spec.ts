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

/** Everything the runner says to a reader who only starts listening after a while. */
function saidToASlowReader(folder: string): Promise<{ code: number | null; said: string }> {
  const runner = resolve('../../scripts/run-test-parts.mjs')
  const child = spawn('node', [runner, 'node'], {
    cwd: folder,
    env: { ...process.env, PATH: `${folder}${delimiter}${process.env.PATH}` },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  let said = ''
  setTimeout(() => child.stdout?.on('data', (chunk) => (said += chunk)), 1500)
  return new Promise((done) => child.on('close', (code) => done({ code, said })))
}

export default async () => {
  await describe('the runner of the test parts', async () => {
    await it('loses no line of a long failure list into a slow pipe', async () => {
      const folder = mkdtempSync(join(tmpdir(), 'test-parts-'))
      try {
        mkdirSync(join(folder, 'src'))
        writeFileSync(join(folder, 'src', 'test.mts'), 'const PARTS = {\n  only: {\n    someSuite,\n  },\n}\n')
        writeFileSync(join(folder, 'gjsify'), FAILING_GJSIFY)
        chmodSync(join(folder, 'gjsify'), 0o755)

        const { code, said } = await saidToASlowReader(folder)
        expect(code).toBe(1)
        expect(said).toContain('✖ failure 20000\n')
        expect(said).toContain('✗ 1 of 1 parts failed')
      } finally {
        rmSync(folder, { recursive: true, force: true })
      }
    })
  })
}
