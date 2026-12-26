// Stops a test run that would write into the real folders of who started it.
//
// `scripts/test-home.mjs` gives each `gjsify test` a throwaway home. A test
// bundle started by hand has none, and neither has a run whose
// `gjsify.config.js` fails to load: `gjsify test` goes on without a word.
declare const process: { env: Record<string, string | undefined> }

if (!process.env.PIXELRPG_TEST_HOME) {
  throw new Error('no throwaway home for this test run: start it with `gjsify test` (see scripts/test-home.mjs)')
}
