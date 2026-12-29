#!/usr/bin/env node
/**
 * Declared-asset guard.
 *
 * `package.json#gjsify` blocks (`flatpak`, `ship`, `storybook`) declare
 * SOURCE files by path — an icon, a gschema, a licence file, a directory of
 * fonts. Nothing ever checked that those paths resolve. This bit for real:
 * `apps/maker-gjs/package.json#gjsify.flatpak.icon` pointed at
 * `data/icons/hicolor/scalable/apps/org.pixelrpg.maker.svg`, which never
 * existed — `data/icons/` only ever held three symbolic action icons. Every
 * packaged build, the Flatpak included, installed with no application icon,
 * and nothing reported it; a human found it by reading the file.
 *
 * This guard fails (exit 1) if a declared asset path — see
 * `CHECKED_ASSET_FIELDS` and `SPRITE_SET_ASSET_FIELDS` below — does not
 * resolve to a real file or directory relative to the file that declares it.
 * Sprite-set descriptors declare paths the same way (their sheet, and the
 * licence text that has to travel with borrowed art) and are checked in a
 * second pass. The last pass wants a source and a licence for every picture and
 * sound we ship.
 *
 * What it deliberately does NOT check (a wrong answer here is worse than no
 * check, because a check that flags build output as "missing" gets disabled
 * within a week — see `DELIBERATELY_SKIPPED` below for the full list and the
 * reasoning behind each entry):
 *  - fields that are identifiers, URLs or glob patterns applied inside a
 *    build sandbox, not local filesystem paths (`appId`, `command`,
 *    `iconRemote`, `homepageUrl`, `*.cleanup`, …) — these are excluded by
 *    simply not being in `CHECKED_ASSET_FIELDS`, not by heuristics on the
 *    string value (a heuristic like "contains a slash" would also flag a
 *    reverse-DNS-ish path segment or misfire on a Windows-style value; an
 *    explicit field allowlist can't be fooled that way).
 *  - `gjsify.ship.bundle` / `outDir` / `localeDir` — these name a BUILD
 *    OUTPUT (the bundled entry point, the packaging output root, the
 *    compiled `.mo` catalogue directory) that a clean checkout never has;
 *    requiring them to pre-exist would make the guard fail right after
 *    `git clone`.
 *  - `gjsify.ship.bundledTypelibs` — paths into `node_modules/@gjsify/*`
 *    prebuilds; existence depends on install state, not the committed
 *    source tree.
 *
 * Runs in CI (Node is already provisioned for the gjsify CLI bootstrap) and
 * locally via `node scripts/check-declared-assets.mjs` at the workspace
 * root.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BUILTIN_SOUND_ASSET_DIR,
  BUILTIN_SOUND_LICENSE_FILE,
  builtinSoundFiles,
  resolveBuiltinSoundFile,
} from '../packages/engine/src/services/builtin-sounds.ts'
import { soundFilesToCheck } from '../packages/engine/src/services/sound-bank.ts'
import { isBuiltinSoundPath } from '../packages/engine/src/types/data/SoundEntry.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Dot-path patterns (relative to a package's `gjsify` block) whose STRING
 * VALUE is a project-relative path to a source file/directory that must
 * exist. `'*'` matches any single object key (used for `extraFiles`, a
 * `Record<destination, source>` — the destination prefixes are arbitrary,
 * only the source values are paths).
 *
 * Grounded in `@gjsify/cli`'s `ConfigDataFlatpak` / `ConfigDataShip` /
 * `AppMetadata` types (`node_modules/@gjsify/cli/lib/types/config-data.d.ts`)
 * plus the storybook command's own config read
 * (`node_modules/@gjsify/cli/lib/commands/storybook.js`), not guessed:
 *  - `flatpak.icon` / `ship.icon` — scalable SVG icon (AppMetadata; "when
 *    set, init verifies the file exists").
 *  - `flatpak.lockfile` — "Source-of-truth lockfile for `gjsify flatpak
 *    deps` — `yarn.lock` or `package-lock.json`".
 *  - `ship.schemas` — "A `*.gschema.xml` file, or a directory of them."
 *  - `ship.licenseFile` — "Licence file."
 *  - `ship.fonts` — "A font file, or a directory of them, the application
 *    SHIPS" (committed source, unlike the compiled `localeDir` output).
 *  - `ship.extraFiles.*` — "prefix-relative destination → project-relative
 *    source"; the VALUES are the source paths.
 *  - `storybook.stories` — directory scanned for `*.story.ts` (default
 *    `'src'`, which always exists, so this only fires when explicitly set).
 */
const CHECKED_ASSET_FIELDS = [
  ['flatpak', 'icon'],
  ['flatpak', 'lockfile'],
  ['ship', 'icon'],
  ['ship', 'schemas'],
  ['ship', 'licenseFile'],
  ['ship', 'fonts'],
  ['ship', 'extraFiles', '*'],
  ['storybook', 'stories'],
]

/** Glob metacharacters — a value containing one is matched, not required verbatim. */
const GLOB_CHARS = /[*?[]/

/** Convert a single glob segment (`*`/`?` only) to a RegExp. */
function globToRegExp(pattern) {
  const escaped = pattern
    .replace(/[.+^${}()|\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.')
  return new RegExp(`^${escaped}$`)
}

/**
 * A declared path may legitimately be a glob (none of today's fields are,
 * but `CHECKED_ASSET_FIELDS` is a field-name allowlist, not a value-shape
 * guess, so a future field carrying one is handled rather than false-failed).
 * Only the FINAL path segment is treated as a pattern — matches this
 * repo's fields, which never nest globs mid-path.
 */
function assetExists(pkgDir, relPath) {
  const abs = join(pkgDir, relPath)
  if (existsSync(abs)) return true
  if (!GLOB_CHARS.test(relPath)) return false

  const lastSlash = relPath.lastIndexOf('/')
  const dirPart = lastSlash === -1 ? '.' : relPath.slice(0, lastSlash)
  const basePattern = lastSlash === -1 ? relPath : relPath.slice(lastSlash + 1)
  const dirAbs = join(pkgDir, dirPart)
  if (!existsSync(dirAbs)) return false
  const re = globToRegExp(basePattern)
  return readdirSync(dirAbs).some((entry) => re.test(entry))
}

/** Walk `node` along `pattern`, expanding `'*'` segments, collecting string leaves. */
function resolveMatches(node, pattern, pathAcc, out) {
  if (pattern.length === 0) {
    if (typeof node === 'string') out.push({ dotPath: pathAcc.join('.'), value: node })
    return
  }
  if (node === null || typeof node !== 'object') return
  const [head, ...rest] = pattern
  if (head === '*') {
    for (const key of Object.keys(node)) resolveMatches(node[key], rest, [...pathAcc, key], out)
    return
  }
  if (Object.hasOwn(node, head)) resolveMatches(node[head], rest, [...pathAcc, head], out)
}

/** Expand the root `package.json#workspaces` globs (one level of `dir/*` only — matches this repo). */
function listWorkspacePackageDirs(root) {
  const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const dirs = ['.']
  for (const pattern of rootPkg.workspaces ?? []) {
    const m = pattern.match(/^(.*)\/\*$/)
    if (!m) {
      dirs.push(pattern)
      continue
    }
    const base = join(root, m[1])
    if (!existsSync(base)) continue
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (entry.isDirectory()) dirs.push(join(m[1], entry.name))
    }
  }
  return dirs
}

let failures = 0

for (const dir of listWorkspacePackageDirs(ROOT)) {
  const pkgDir = join(ROOT, dir)
  const pkgJsonPath = join(pkgDir, 'package.json')
  let pkg
  try {
    pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'))
  } catch {
    continue
  }
  const gjsifyBlock = pkg.gjsify
  if (!gjsifyBlock || typeof gjsifyBlock !== 'object') continue

  const pkgName = pkg.name ?? relative(ROOT, pkgDir) ?? '.'
  const matches = []
  for (const pattern of CHECKED_ASSET_FIELDS) resolveMatches(gjsifyBlock, pattern, [], matches)

  for (const { dotPath, value } of matches) {
    if (!value || !assetExists(pkgDir, value)) {
      console.error(
        `✗ [${pkgName}] gjsify.${dotPath} → "${value}" does not exist (resolved from ${relative(ROOT, pkgDir) || '.'})`,
      )
      failures++
    }
  }
}

/**
 * Second pass: the sprite-set descriptors in each game's `spritesets`
 * directory.
 *
 * Same bug class, different declaration site. A sprite set names its sheet
 * (`image.path`) and — when the art is someone else's — the licence text
 * that has to travel with it (`properties.licenseFile`, how
 * `games/blank-starter/spritesets/roguelike.json` carries Kenney's CC0
 * notice). Both are project-relative source paths that nothing verified:
 * rename the PNG and the set loads to a blank gallery, drop the licence
 * sidecar and the project ships third-party art with no attribution and
 * no way to notice.
 *
 * Only the fields that ARE declared are checked. A set with no
 * `licenseFile` is not a failure here: most sets are our own art. That
 * every picture says where it is from is the last pass.
 */
const SPRITE_SET_ASSET_FIELDS = [
  ['image', 'path'],
  ['properties', 'licenseFile'],
]

for (const dir of listWorkspacePackageDirs(ROOT)) {
  const setsDir = join(ROOT, dir, 'spritesets')
  if (!existsSync(setsDir)) continue
  for (const entry of readdirSync(setsDir)) {
    if (!entry.endsWith('.json')) continue
    const rel = join(dir, 'spritesets', entry)
    let data
    try {
      data = JSON.parse(readFileSync(join(setsDir, entry), 'utf8'))
    } catch (error) {
      // Not skipped: a descriptor that does not parse declares no paths,
      // so swallowing it would turn a broken sprite set into a silent
      // pass of the very check it should fail hardest.
      console.error(`✗ [${rel}] is not valid JSON: ${error.message}`)
      failures++
      continue
    }
    const matches = []
    for (const pattern of SPRITE_SET_ASSET_FIELDS) resolveMatches(data, pattern, [], matches)
    for (const { dotPath, value } of matches) {
      if (!value || !assetExists(setsDir, value)) {
        console.error(`✗ [${rel}] ${dotPath} → "${value}" does not exist`)
        failures++
      }
    }
  }
}

/**
 * Sound-bank pass: every `sounds[]` entry of a game project names its audio
 * file (`path`) and, for borrowed audio, a licence text (`licenseFile`),
 * both relative to the project file. `builtin:<id>` paths name the starter
 * bank: they are checked against the bank the engine ships, and the files of
 * that bank against `packages/engine/assets/sounds`. The file list comes from
 * the engine's own `soundFilesToCheck`, so there is one rule, not two.
 */
function soundBankAssetFailures(project, projectDir, rel) {
  const failures = []
  const sounds = Array.isArray(project?.sounds) ? project.sounds : []
  for (const [index, sound] of sounds.entries()) {
    const value = sound?.path
    if (typeof value === 'string' && isBuiltinSoundPath(value) && resolveBuiltinSoundFile(value) === undefined) {
      failures.push(`✗ [${rel}] sounds[${index}].path → "${value}" is not in the shipped starter bank`)
    }
  }
  for (const file of soundFilesToCheck(project)) {
    if (!assetExists(projectDir, file)) failures.push(`✗ [${rel}] sounds: "${file}" does not exist`)
  }
  return failures
}

/** Every file the engine's starter bank names must ship, with the licence text. */
function builtinSoundBankFailures() {
  const dir = join(ROOT, 'packages/engine', BUILTIN_SOUND_ASSET_DIR)
  return [...builtinSoundFiles(), BUILTIN_SOUND_LICENSE_FILE]
    .filter((file) => !existsSync(join(dir, file)))
    .map((file) => `✗ [starter sound bank] ${BUILTIN_SOUND_ASSET_DIR}/${file} does not exist`)
}

for (const message of builtinSoundBankFailures()) {
  console.error(message)
  failures++
}

for (const dir of listWorkspacePackageDirs(ROOT)) {
  const projectFile = join(ROOT, dir, 'game-project.json')
  if (!existsSync(projectFile)) continue
  const rel = join(dir, 'game-project.json')
  let project
  try {
    project = JSON.parse(readFileSync(projectFile, 'utf8'))
  } catch (error) {
    console.error(`✗ [${rel}] is not valid JSON: ${error.message}`)
    failures++
    continue
  }
  for (const message of soundBankAssetFailures(project, join(ROOT, dir), rel)) {
    console.error(message)
    failures++
  }
}

/**
 * Third pass: every tile a map places must name a sprite its sprite set
 * defines, and the set must be one the map declares. Map tiles carry LOCAL
 * ids (`row * columns + col`, not `firstGid + id`); a port that writes
 * gid-style ids shifts the whole picture by one cell, and at the sheet
 * edge the id falls off the set entirely. The shift is only caught when it
 * leaves the set — the interior case needs the render check in the PR
 * that introduced this pass (tree-house-cozy was 1-off everywhere).
 */
for (const dir of listWorkspacePackageDirs(ROOT)) {
  const mapsDir = join(ROOT, dir, 'maps')
  if (!existsSync(mapsDir)) continue
  for (const entry of readdirSync(mapsDir)) {
    if (!entry.endsWith('.json')) continue
    const rel = join(dir, 'maps', entry)
    let map
    try {
      map = JSON.parse(readFileSync(join(mapsDir, entry), 'utf8'))
    } catch {
      continue
    }
    const sets = new Map()
    for (const ref of map.spriteSets ?? []) {
      try {
        const set = JSON.parse(readFileSync(join(mapsDir, ref.path), 'utf8'))
        sets.set(ref.id, new Set((set.sprites ?? []).map((sprite) => sprite.id)))
      } catch {
        console.error(`✗ [${rel}] sprite set "${ref.id}" (${ref.path}) cannot be read`)
        failures++
      }
    }
    const reported = new Set()
    for (const layer of map.layers ?? []) {
      for (const tile of layer.sprites ?? []) {
        const ids = sets.get(tile.spriteSetId)
        const key = `${tile.spriteSetId}#${tile.spriteId}`
        if (ids?.has(tile.spriteId) || reported.has(key)) continue
        reported.add(key)
        console.error(
          `✗ [${rel}] layer "${layer.name}" places ${key} at ${tile.x},${tile.y}: no such sprite in the set`,
        )
        failures++
      }
    }
  }
}

/**
 * Fourth pass: every sprite a starter pack offers as a thing's picture must
 * exist in the pack's sprite set, or a new chest is silently invisible.
 */
const packsFile = join(ROOT, 'games/starter-packs.json')
for (const pack of JSON.parse(readFileSync(packsFile, 'utf8')).packs ?? []) {
  const set = JSON.parse(readFileSync(join(ROOT, 'games', pack.spriteSet), 'utf8'))
  const ids = new Set(set.sprites.map((sprite) => sprite.id))
  for (const [templateId, pictures] of Object.entries(pack.pictures ?? {})) {
    for (const id of pictures) {
      if (ids.has(id)) continue
      console.error(`✗ [games/starter-packs.json] ${pack.id}.pictures.${templateId} → ${id} is not in the sprite set`)
      failures++
    }
  }
}

/**
 * Last pass: every picture and sound under these folders says where it is
 * from. Either the sprite set that shows it names an author and a licence, or a
 * credits or licence text beside or above it names the file. One without a
 * source may belong to somebody, and it goes into every game made here.
 */
const SHIPPED_MEDIA = ['games', 'packages/engine/assets']
const MEDIA = /\.(png|jpe?g|webp|gif|svg|ogg|wav|mp3)$/i
const SOURCE_TEXT = /^(CREDITS|LICEN[SC]E)\b.*\.(md|txt)$|\.LICENSE\.txt$/i

const saysSource = ({ author, license } = {}) => Boolean(author) && Boolean(license)

function mediaWithoutSource(dir, textsAbove = '') {
  const entries = readdirSync(dir, { withFileTypes: true }).filter(
    ({ name }) => !['node_modules', 'dist'].includes(name),
  )
  const files = entries.filter((entry) => entry.isFile()).map(({ name }) => name)
  const texts = files.filter((name) => SOURCE_TEXT.test(name)).map((name) => readFileSync(join(dir, name), 'utf8'))
  const named = [textsAbove, ...texts].join('\n')
  // Whole names only: `corn.png` is not named by `popcorn.png`.
  const names = new Set(named.match(/[\w-]+(\.[\w-]+)+/g))
  const shown = new Set()
  for (const file of files.filter((name) => name.endsWith('.json'))) {
    const { image, properties } = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    if (image?.path && saysSource(properties)) shown.add(basename(image.path))
  }
  return [
    ...files.filter((name) => MEDIA.test(name) && !names.has(name) && !shown.has(name)).map((name) => join(dir, name)),
    ...entries.filter((entry) => entry.isDirectory()).flatMap(({ name }) => mediaWithoutSource(join(dir, name), named)),
  ]
}

for (const file of SHIPPED_MEDIA.flatMap((dir) => mediaWithoutSource(join(ROOT, dir)))) {
  console.error(
    `✗ [${relative(ROOT, file)}] has no source: name its author and licence in the sprite set or in CREDITS.md`,
  )
  failures++
}

if (failures > 0) {
  console.error(`\n${failures} asset(s) missing or without a source. Fix the path, the file or its credit.`)
  process.exit(1)
}
console.log('✓ Every declared gjsify and sprite-set asset path resolves, and every picture and sound names its source')
