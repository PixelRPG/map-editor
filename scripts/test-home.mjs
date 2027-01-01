/**
 * Gives every `gjsify test` a throwaway home, so that no test writes into the
 * app data of who runs it. Imported by the `gjsify.config.js` of each package
 * whose tests can reach those folders; `check:test-home` holds that.
 *
 * Here and not in a test entry, because GJS asks for the cache folder before
 * it runs the first line of a script, and GLib remembers the answer: only the
 * environment of the process is early enough. `gjsify test` reads the config
 * before it starts one, whatever `--entry` it is given.
 *
 * A runner that has a home for its tests sets `PIXELRPG_TEST_HOME` beside the
 * folders, and it stays. The XDG variables alone do not say that: people set
 * them for their real folders.
 *
 * English as in CI, or a game would show the German names it has on a German desktop.
 * A test for another language sets its own.
 */
import { privateEnv } from './private-home.mjs'

// On GJS the launcher of the CLI puts a `--` before the command.
const command = process.argv.slice(2).find((arg) => arg !== '--')

if (command === 'test' && !process.env.PIXELRPG_TEST_HOME) {
  Object.assign(process.env, privateEnv({ PIXELRPG_TEST_HOME: '1', LANGUAGE: 'en' }))
}
