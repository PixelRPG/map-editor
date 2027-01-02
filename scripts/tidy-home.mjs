/**
 * Empties the throwaway home after each spec. A part has one home for all its specs
 * (`test-home.mjs`), and a game one of them opened stood in the list of the next:
 * what that one found was a question of who is in which part.
 *
 * Only what the app keeps goes. GTK and the drivers have their caches there too, which
 * take long to make and say nothing of a spec.
 */
import { rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { HOME_NAME } from './private-home.mjs'

const OF_THE_APP = ['pixelrpg', 'pixelrpg-maker', 'Trash']

/** Does nothing in a home that is not one of `privateEnv`: it may be somebody's own. */
export function emptyHome(env = process.env) {
  const data = env.XDG_DATA_HOME
  if (!env.PIXELRPG_TEST_HOME || !data || !basename(dirname(data)).startsWith(HOME_NAME)) return
  const home = dirname(data)
  for (const kind of ['data', 'state', 'cache']) {
    for (const folder of OF_THE_APP) rmSync(join(home, kind, folder), { recursive: true, force: true })
  }
  rmSync(join(home, 'documents'), { recursive: true, force: true })
}
