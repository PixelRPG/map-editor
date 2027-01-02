#!/usr/bin/env node
/**
 * Combat-boundary guard.
 *
 * Standing rule: nothing outside the `combat-action` game system imports
 * combat. `stats` and `inventory` are base systems that later systems
 * (`combat-turn`, `economy`) reuse; if a base file reaches into the realtime
 * combat set, a second combat provider inherits the realtime rules and the
 * `provides: 'combat'` switch stops meaning anything.
 *
 * Fails (exit 1) when a source file outside `COMBAT_MODULES` plus
 * `ALLOWED_CONSUMERS` imports one of them — by path, or by naming one of their
 * exports through a barrel or the package entry.
 *
 * Barrels: an `index.ts` that only `export *`s is the generated re-export
 * surface, so it is never an offender itself; what counts is who imports a
 * combat symbol THROUGH it, which is checked by name.
 *
 * An exception needs BOTH a `combat-boundary-ok:` marker in the file and an
 * entry in `EXPECTED_EXEMPTIONS` (the discipline of check-orphan-components).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = 'packages/engine/src/'

/** The combat set, relative to `packages/engine/src/`. */
const COMBAT_MODULES = [
  'components/combat-session.component.ts',
  'components/hero-fight.component.ts',
  'components/weapon.component.ts',
  'components/hurtbox.component.ts',
  'components/invulnerable.component.ts',
  'components/invulnerable-until.component.ts',
  'components/knockback.component.ts',
  'components/hostile.component.ts',
  'components/hostile-runtime.component.ts',
  'components/hit-blink.component.ts',
  'components/swing-arc.component.ts',
  'components/lunge.component.ts',
  'components/enemy-hearts.component.ts',
  'components/friend-fight.component.ts',
  'components/sees-stars.component.ts',
  'systems/fight-clock.system.ts',
  'systems/melee-attack.system.ts',
  'systems/hostile-ai.system.ts',
  'systems/friend-fight.system.ts',
  'systems/knockback.system.ts',
  'systems/defeat.system.ts',
  'systems/sitting-out.system.ts',
  'systems/attack-hint.system.ts',
  'systems/hit-effect.system.ts',
  'systems/lunge.system.ts',
  'systems/enemy-hearts.system.ts',
  'systems/thrown-hit.system.ts',
  'systems/seen-stars.system.ts',
  'utils/combat.ts',
  'entity/specs/weapon.ts',
  'entity/specs/hostile.ts',
  'entity/specs/hurtbox.ts',
  'entity/specs/invulnerable.ts',
].map((p) => SRC + p)

/** Files that may import the set without being in it: the provider and the tests of the set. */
const ALLOWED_CONSUMERS = [
  `${SRC}game-systems/specs/combat-action.ts`,
  `${SRC}systems/combat-action.spec.ts`,
  `${SRC}systems/walkers.spec.ts`,
  `${SRC}systems/attack-hint.system.spec.ts`,
  `${SRC}systems/hit-effect.system.spec.ts`,
  `${SRC}systems/lunge.system.spec.ts`,
  `${SRC}systems/enemy-hearts.system.spec.ts`,
  `${SRC}systems/seen-stars.system.spec.ts`,
  `${SRC}systems/looks-on.spec.ts`,
  `${SRC}engine/slow-frames-in-a-run.spec.ts`,
  `${SRC}engine/map-held-in-a-run.spec.ts`,
  `${SRC}engine/hearts-across-maps.spec.ts`,
  `${SRC}engine/heroes-in-a-run.spec.ts`,
  `${SRC}engine/apart-rig.ts`,
  `${SRC}engine/friend-fight-in-a-run.spec.ts`,
  `${SRC}engine/throw-at-an-enemy.spec.ts`,
  `${SRC}engine/sitting-out-in-a-run.spec.ts`,
  `${SRC}engine/rules-in-a-run.spec.ts`,
]

const ALLOW_MARKER = 'combat-boundary-ok'

const EXPECTED_EXEMPTIONS = {
  [`${SRC}play-line/scene-watch.ts`]:
    '2026-12-30: tells other devices how much longer somebody blinks, which only InvulnerableUntilComponent says; removed when a neutral component does',
  [`${SRC}play-line/led-scene.ts`]:
    '2026-12-30: lets somebody blink as long as the leader says, with InvulnerableUntilComponent; removed when a neutral component does',
  [`${SRC}services/route-overlay.ts`]:
    '2026-12-24: draws the round of a patrol, which only HostileComponent tells; removed when walkers are claimed by a neutral marker',
  [`${SRC}systems/npc-movement.system.ts`]:
    '2026-12-06: leaves hostile walkers to HostileAiSystem via HostileComponent; removed when walkers are claimed by a neutral marker',
}

function collect(dir, acc = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist') continue
    const full = join(dir, e.name)
    if (e.isDirectory()) collect(full, acc)
    else if (/\.m?ts$/.test(e.name)) acc.push(full)
  }
  return acc
}

const rootPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const pkgDirs = []
for (const pattern of rootPkg.workspaces ?? []) {
  const m = pattern.match(/^(.*)\/\*$/)
  if (!m) {
    pkgDirs.push(pattern)
    continue
  }
  for (const e of readdirSync(join(ROOT, m[1]), { withFileTypes: true }))
    if (e.isDirectory()) pkgDirs.push(`${m[1]}/${e.name}`)
}
const sources = []
for (const dir of pkgDirs) {
  try {
    for (const f of collect(join(ROOT, dir, 'src'))) {
      sources.push({ path: relative(ROOT, f).split('\\').join('/'), source: readFileSync(f, 'utf8') })
    }
  } catch {}
}

let failures = 0
const byPath = new Map(sources.map((s) => [s.path, s]))
const symbols = new Set()
for (const path of COMBAT_MODULES) {
  const s = byPath.get(path)
  if (!s) {
    console.error(`✗ COMBAT_MODULES names ${path}, which does not exist — the list is stale`)
    failures++
    continue
  }
  for (const m of s.source.matchAll(/^export (?:class|function|const|interface|type|enum) (\w+)/gm)) symbols.add(m[1])
}

const inSet = new Set([...COMBAT_MODULES, ...ALLOWED_CONSUMERS])
const importRe = /\b(?:import|export)\s+(?:type\s+)?(?:([\w*\s{},]*?)\s+from\s+)?['"]([^'"]+)['"]/g

function offence({ path, source }) {
  for (const m of source.matchAll(importRe)) {
    const [, clause = '', spec] = m
    if (spec.startsWith('.')) {
      const target = relative(ROOT, resolve(ROOT, dirname(path), spec))
        .split('\\')
        .join('/')
      if (inSet.has(target) && COMBAT_MODULES.includes(target)) return `${spec}`
      if (!/\.ts$/.test(target) && inSet.has(`${target}.ts`) && COMBAT_MODULES.includes(`${target}.ts`))
        return `${spec}`
      if (!/(^|\/)index(\.ts)?$|\/(components|systems|utils|specs)$/.test(target) && !target.endsWith('/index')) {
        const isDir = sources.some((s) => s.path.startsWith(`${target}/index`))
        if (!isDir) continue
      }
    } else if (!spec.startsWith('@pixelrpg/engine')) continue
    const names = [...clause.matchAll(/(\w+)(?:\s+as\s+\w+)?\s*(?:,|\}|$)/g)].map((n) => n[1])
    const hit = names.find((n) => symbols.has(n))
    if (hit) return `${hit} via ${spec}`
  }
  return null
}

const offenders = new Map()
for (const file of sources) {
  if (inSet.has(file.path) || file.path.endsWith('/index.ts')) continue
  const why = offence(file)
  if (why) offenders.set(file.path, why)
}

for (const [path, why] of [...offenders].sort()) {
  const marked = byPath.get(path).source.includes(ALLOW_MARKER)
  const pinned = Object.hasOwn(EXPECTED_EXEMPTIONS, path)
  if (marked && pinned) continue
  if (marked) console.error(`✗ ${path} carries "${ALLOW_MARKER}" but is not in EXPECTED_EXEMPTIONS`)
  else if (pinned) console.error(`✗ ${path} is in EXPECTED_EXEMPTIONS but carries no "${ALLOW_MARKER}" marker`)
  else
    console.error(`✗ ${path} imports combat (${why}) — only game-systems/specs/combat-action.ts and the combat set may`)
  failures++
}
for (const path of Object.keys(EXPECTED_EXEMPTIONS)) {
  if (!offenders.has(path)) {
    console.error(`✗ ${path} is in EXPECTED_EXEMPTIONS but no longer imports combat — drop the entry and the marker`)
    failures++
  }
}

if (failures > 0) {
  console.error(
    `\n${failures} combat-boundary violation(s). Move the dependency into combat-action, or pin it deliberately.`,
  )
  process.exit(1)
}
console.log(
  `✓ nothing outside combat-action imports its ${COMBAT_MODULES.length} modules (${Object.keys(EXPECTED_EXEMPTIONS).length} pinned exemptions)`,
)
