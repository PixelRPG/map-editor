#!/usr/bin/env node
/**
 * The drawing tools of the maker for an assistant, from this workspace: an MCP
 * server on the standard streams, or one call. The words are those of
 * `pixelrpg-assistant` (`apps/maker-gjs/src/assistant/start-options.ts`):
 *
 *   claude mcp add pixelrpg -- node <here>/scripts/assistant.mjs --game <folder> --pictures full
 *   node scripts/assistant.mjs --game games/harvest --pictures full call look_at_pictures '{}'
 *   node scripts/assistant.mjs --game <copy> --pictures full calls hat.json --out hat
 *
 * Needs a built maker (`gjsify workspace @pixelrpg/maker-gjs run build:assistant`).
 * It changes the game it is given: take a copy to try things.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { natives } from './browser/gjs.mjs'

const PROGRAM = join(dirname(fileURLToPath(import.meta.url)), '../apps/maker-gjs/dist/assistant/pixelrpg-assistant')

if (!existsSync(PROGRAM)) {
  console.error('Build it first: gjsify workspace @pixelrpg/maker-gjs run build:assistant')
  process.exit(2)
}
// `gjsify run` would write its own line where the agent expects an answer.
const child = spawn('gjs', ['-m', PROGRAM, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, ...natives() },
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('close', (code) => {
  process.exitCode = code ?? 1
})
