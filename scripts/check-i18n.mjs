#!/usr/bin/env node
/**
 * Translation-catalogue guard.
 *
 * `packages/translations` extracts every `_()` / `N_()` / `ngettext` call in the `.ts` and
 * `.blp` sources into `org.pixelrpg.maker.pot` and merges it into each `<lang>.po`. A new UI
 * string that nobody extracted is not an error anywhere: the app runs, the tests pass, and the
 * German user sees one English label among German ones. This guard fails (exit 1) if
 *  - re-running the extraction changes the committed `.pot` or any `.po` (stale catalogue), or
 *  - a `.po` has an untranslated or fuzzy entry, or `msgfmt --check` rejects it, or
 *  - a `.po` keeps the text of a string that is gone (`#~`), or
 *  - a source puts somebody's words between “ and ” by itself: German has other marks, so that
 *    is a string like any other, `_('“%s”')`, or
 *  - a German text puts an ending behind a value, as in "%ss Spiel": right for Mia and wrong for
 *    Lukas, Max and Moritz. "Das Spiel von %s" is right for everybody, or
 *  - a source translates a template with a value in it: no catalogue has that sentence.
 *
 * Fix: `npm run i18n:extract`, translate the new entries in `de.po`, commit both.
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(repo, 'packages', 'translations')
const catalogues = () =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.pot') || f.endsWith('.po'))
    .sort()
const snapshot = () => Object.fromEntries(catalogues().map((f) => [f, readFileSync(join(dir, f), 'utf8')]))

const before = snapshot()
execFileSync('gjsify', ['workspace', '@pixelrpg/translations', 'build'], { cwd: repo, stdio: 'pipe' })
const after = snapshot()

const problems = []
for (const f of new Set([...Object.keys(before), ...Object.keys(after)])) {
  if (before[f] !== after[f]) problems.push(`${f} is stale — re-run \`npm run i18n:extract\` and commit it`)
}
for (const f of catalogues().filter((n) => n.endsWith('.po'))) {
  try {
    const out = execFileSync('msgfmt', ['--check', '--statistics', '-o', '/dev/null', join(dir, f)], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    void out
  } catch (e) {
    problems.push(`${f}: msgfmt --check failed: ${String(e.stderr || e.message).trim()}`)
  }
  const stats = execFileSync('sh', ['-c', `msgfmt --statistics -o /dev/null "${join(dir, f)}" 2>&1`], {
    encoding: 'utf8',
  })
  const gone = after[f].split('\n').findIndex((line) => line.startsWith('#~'))
  if (gone >= 0) problems.push(`${f}:${gone + 1} keeps a text no source has any more — delete the \`#~\` lines`)
  if (/unübersetzt|untranslated|fuzzy|ungenau/i.test(stats)) problems.push(`${f}: ${stats.trim()}`)
}

const NO_ENDING = 'puts an ending behind a value — "von %s" is right for every name'
let isGerman = false
for (const [i, line] of after['de.po'].split('\n').entries()) {
  if (/^(msgid|msgstr|#)/.test(line)) isGerman = line.startsWith('msgstr')
  if (isGerman && /%(\d+\$)?[sd][\p{L}’']/u.test(line)) problems.push(`de.po:${i + 1} ${NO_ENDING}`)
}
// The engine has its few words in the source, in both languages.
for (const f of readdirSync(join(repo, 'packages/engine/src'), { recursive: true })) {
  if (!f.endsWith('.ts') || /\.(spec|test-data|fixture)\.ts$/.test(f)) continue
  for (const [i, line] of readFileSync(join(repo, 'packages/engine/src', f), 'utf8')
    .split('\n')
    .entries()) {
    const german = line.split(/\bde: `/)[1]
    if (german && /\}[\p{L}’']/u.test(german)) problems.push(`packages/engine/src/${f}:${i + 1} ${NO_ENDING}`)
  }
}

// The English fallbacks of two models; their widgets translate each sentence.
const ENGLISH_ONLY = ['condition-model.ts', 'event-action-model.ts']
for (const root of ['packages/gjs/src', 'apps/maker-gjs/src']) {
  for (const f of readdirSync(join(repo, root), { recursive: true })) {
    if (!f.endsWith('.ts') || /\.(spec|probe|test-data|d)\.ts$/.test(f) || ENGLISH_ONLY.includes(basename(f))) continue
    const lines = readFileSync(join(repo, root, f), 'utf8').split('\n')
    lines.forEach((line, i) => {
      if (/\b_\(`[^`]*\$\{/.test(line))
        problems.push(`${root}/${f}:${i + 1} translates a template — use %s or ngettext`)
      if (line.includes('“${')) problems.push(`${root}/${f}:${i + 1} quotes in English — use _('“%s”')`)
    })
  }
}

if (problems.length > 0) {
  console.error('i18n guard failed:\n - ' + problems.join('\n - '))
  process.exit(1)
}
console.log(`i18n guard ok (${catalogues().join(', ')})`)
