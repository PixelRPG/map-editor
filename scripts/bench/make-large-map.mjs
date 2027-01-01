#!/usr/bin/env node
/**
 * Write a large, loadable benchmark project into a temp directory.
 *
 * usage: node scripts/bench/make-large-map.mjs [--seed N] [--out DIR]
 *          [--size 256] [--props 2000] [--people 50] [--hostiles 20]
 *          [--fill-ground 1] [--fill-hero 0.35] [--fill-overlay 0.15]
 *          [--zones 0] [--water 0] [--chasing] [--mood night]
 *          [--flowers 0] [--moving none|cells|picture]
 *          [--no-validate]
 *
 * Prints the path of the written `game-project.json` on stdout (everything
 * else goes to stderr) so a caller can pass it straight to
 * `frame-bench.py --project`.
 *
 * Why this exists: depth sorting, culling and collision all change shape
 * with scale, and the maps of `games/` are small. It is generated rather
 * than committed — a 256×256 map is megabytes of JSON — and NEVER written
 * under `games/`, where every folder is a game that ships.
 *
 * The project reuses the art of `games/harvest` (sprite sets copied
 * into the output directory, so it is relocatable) and the `combat-action`
 * game system. Results from before 2026-12 (`results/`) were measured with
 * the art of an older example: 3 of its 7 ground tiles were solid. Output is a pure function of the arguments: its own PRNG,
 * no `Math.random`, no clock — the same `--seed` writes byte-identical
 * files.
 *
 * What the people do: they carry an `npc-route` with `behavior: 'wander'`, so
 * `NpcMovementSystem` walks the ones near the hero; the 20 hostiles use
 * `behaviour: 'patrol'` over their route. Older builds ignore `behavior`, so the
 * same project runs on main and on a branch.
 *
 * `--zones` adds that many zones with ragged edges and changes nothing else.
 * `--water F` turns a square pond with that share of the map's cells into the
 * ground around the spawn, clear of trees and things, and switches swimming
 * on: a run then starts with the hero in the water.
 * `--chasing` puts the hostiles around the spawn and lets them run after the hero,
 * as fast as the hero is, so that all of them ask for walls all the time.
 * `--flowers` covers a square around the spawn with that many flowers, on a layer of their own over
 * the ground and clear of everything else. `--moving` says who lets them and the pond move: nobody,
 * each cell by naming an animation of the sheet, or the picture itself (`SpriteDataSet.moves`).
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const SOURCE = resolve(HERE, '../../games/harvest')
const SPRITESETS = ['garden', 'people-child', 'people-granny']

function parseArgs(argv) {
  const opts = {
    seed: 1,
    out: undefined,
    size: 256,
    props: 2000,
    people: 50,
    hostiles: 20,
    fillGround: 1,
    fillHero: 0.35,
    fillOverlay: 0.15,
    zones: 0,
    water: 0,
    flowers: 0,
    moving: 'none',
    chasing: false,
    mood: null,
    validate: true,
  }
  const numeric = {
    '--seed': 'seed',
    '--size': 'size',
    '--props': 'props',
    '--people': 'people',
    '--hostiles': 'hostiles',
    '--fill-ground': 'fillGround',
    '--fill-hero': 'fillHero',
    '--fill-overlay': 'fillOverlay',
    '--zones': 'zones',
    '--water': 'water',
    '--flowers': 'flowers',
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--out') opts.out = argv[++i]
    else if (arg === '--mood') opts.mood = argv[++i]
    else if (arg === '--moving') opts.moving = argv[++i]
    else if (arg === '--no-validate') opts.validate = false
    else if (arg === '--chasing') opts.chasing = true
    else if (arg in numeric) {
      const value = Number(argv[++i])
      if (!Number.isFinite(value)) throw new Error(`${arg} needs a number`)
      opts[numeric[arg]] = value
    } else throw new Error(`unknown argument ${arg}`)
  }
  return opts
}

/** mulberry32 — tiny, seedable, good enough for scattering tiles. */
function makeRng(seed) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    int: (n) => Math.floor(next() * n),
    pick: (list) => list[Math.floor(next() * list.length)],
  }
}

/**
 * Tiles of the sheet `garden`. Written down and not read from a map of the game: the next
 * change of that map would change what is measured. On the ground grass, soil and path, on
 * the planes above it bushes and crowns of trees that stop nobody.
 */
const GROUND_TILES = [142, 144, 145, 146, 147, 152, 153]
const OVERLAY_TILES = [168, 169, 170, 171, 172, 173, 174, 175, 192, 193, 194, 195, 196, 197, 198, 199]

function scatterLayer(rng, size, fill, ids) {
  const sprites = []
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (fill < 1 && rng.next() >= fill) continue
      sprites.push({ x, y, spriteId: rng.pick(ids), spriteSetId: 'garden' })
    }
  }
  return sprites
}

function route(rng, size, cx, cy, radius) {
  const clamp = (v) => Math.max(1, Math.min(size - 2, v))
  const points = []
  for (const [dx, dy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    points.push({
      tileX: clamp(cx + dx * (1 + rng.int(radius))),
      tileY: clamp(cy + dy * (1 + rng.int(radius))),
    })
  }
  return points
}

/** How far from the spawn the hostiles of `--chasing` may start, in tiles. */
const CHASE_RING = 12

function buildEntityLibrary({ chasing }) {
  return [
    {
      id: 'hero',
      name: 'Hero',
      components: [
        { type: 'visual', spriteSetId: 'people-child', spriteId: 3, animationId: 'idle-down' },
        { type: 'movement', tilesPerSec: 6 },
      ],
      editorData: { template: 'character', category: 'hero' },
    },
    {
      id: 'villager',
      name: 'Villager',
      components: [
        { type: 'visual', spriteSetId: 'people-granny', spriteId: 3, animationId: 'idle-down' },
        { type: 'movement', tilesPerSec: 2 },
        { type: 'collision' },
      ],
      editorData: { template: 'character', category: 'npc' },
    },
    {
      id: 'goblin',
      name: 'Goblin',
      components: [
        { type: 'visual', spriteSetId: 'people-granny', spriteId: 3, animationId: 'idle-down' },
        { type: 'movement', tilesPerSec: chasing ? 6 : 2 },
        { type: 'stats', maxHp: 3, hp: 3, attack: 0, defense: 0 },
        { type: 'hostile', behaviour: chasing ? 'chase' : 'patrol', aggroTiles: chasing ? 32 : 4, contactDamage: 1 },
        { type: 'hurtbox' },
        { type: 'collision' },
      ],
      editorData: { template: 'enemy', category: 'hostile' },
    },
    {
      id: 'tree',
      name: 'Tree',
      components: [{ type: 'visual', spriteSetId: 'garden', spriteId: 191 }, { type: 'collision' }],
      editorData: { template: 'custom', category: 'prop' },
    },
    {
      id: 'bush',
      name: 'Bush',
      components: [{ type: 'visual', spriteSetId: 'garden', spriteId: 213 }],
      editorData: { template: 'custom', category: 'prop' },
    },
  ]
}

/** One zone in each field of a grid. Every row ends somewhere else, so an outline is as long as it gets. */
function buildZones({ size, zones, seed }) {
  // Its own numbers, so that the rest of the map stays the same with any count.
  const rng = makeRng(seed + 1)
  const across = Math.ceil(Math.sqrt(zones))
  const field = Math.floor(size / across)
  return Array.from({ length: zones }, (_, i) => {
    const left = (i % across) * field
    const top = Math.floor(i / across) * field
    const cells = Array.from({ length: field - 2 }, (_, row) => [
      top + 1 + row,
      left + 1 + rng.int(field / 4),
      left + field - 2 - rng.int(field / 4),
    ])
    return { id: `zone-${i}`, name: `Zone ${i + 1}`, cells }
  })
}

/** Open water in the middle of a pond, on the sheet `garden`. */
const WATER_TILE = 134

/** Whether a cell lies in the pond of `--water`: a square in the middle of the map. */
function pond({ size, water }) {
  const side = Math.round(size * Math.sqrt(Math.min(1, water)))
  const first = Math.floor((size - side) / 2)
  const inside = (v) => v >= first && v < first + side
  return (x, y) => inside(x) && inside(y)
}

const FLOWER_TILE = 213
/** Any other tiles do for the steps: what is measured is how often they are drawn. */
const STEPS = { [FLOWER_TILE]: [213, 214, 213, 215], [WATER_TILE]: [134, 135, 134, 136] }
const STEP_MS = 250

/** The same pictures move, once because the cells say so and once because the sheet does. */
function setMoving(layers, sheet, who) {
  const framesOf = (spriteId) => STEPS[spriteId].map((id) => ({ spriteId: id, duration: STEP_MS }))
  const ids = Object.keys(STEPS).map(Number)
  if (who === 'cells') {
    sheet.animations = ids.map((id) => ({ id: `moves-${id}`, strategy: 'loop', frames: framesOf(id) }))
    for (const sprite of layers.flatMap(({ sprites }) => sprites))
      if (ids.includes(sprite.spriteId)) sprite.animationId = `moves-${sprite.spriteId}`
  } else if (who === 'picture') {
    const neighbours = { [FLOWER_TILE]: 'wind', [WATER_TILE]: 'together' }
    for (const sprite of sheet.sprites)
      if (ids.includes(sprite.id)) sprite.moves = { frames: framesOf(sprite.id), neighbours: neighbours[sprite.id] }
  } else if (who !== 'none') throw new Error(`--moving none, cells or picture, and not ${who}`)
}

/** A square of `count` flowers in the middle, over the ground; nothing else stands there. */
function meadow(layers, { size, flowers }) {
  const side = Math.ceil(Math.sqrt(flowers))
  const first = Math.floor((size - side) / 2)
  const inside = ({ x, y }) => x >= first && x < first + side && y >= first && y < first + side
  const sprites = Array.from({ length: flowers }, (_, i) => ({
    x: first + (i % side),
    y: first + Math.floor(i / side),
    spriteId: FLOWER_TILE,
    spriteSetId: 'garden',
  }))
  const clear = layers.map((layer) =>
    layer.plane === 'ground' ? layer : { ...layer, sprites: layer.sprites.filter((sprite) => !inside(sprite)) },
  )
  clear.splice(1, 0, { id: 'layer_flowers', name: 'Flowers', visible: true, plane: 'ground', sprites })
  return clear
}

/** Replaces the ground in the pond and drops what stood on it. Draws no numbers, so the rest stays. */
function flood(layers, wet) {
  return layers.map((layer) => ({
    ...layer,
    sprites:
      layer.plane === 'ground'
        ? layer.sprites.map((s) => (wet(s.x, s.y) ? { ...s, spriteId: WATER_TILE } : s))
        : layer.sprites.filter((s) => !wet(s.x, s.y)),
  }))
}

function buildMap(opts, rng) {
  const { size } = opts
  const center = Math.floor(size / 2)
  const wet = opts.water > 0 ? pond(opts) : () => false
  const occupied = new Set([`${center},${center}`])
  const free = (near = size) => {
    for (;;) {
      const tileX = 1 + rng.int(size - 2)
      const tileY = 1 + rng.int(size - 2)
      const key = `${tileX},${tileY}`
      // Keep the spawn clearing empty so the hero is not born inside a tree.
      if (Math.abs(tileX - center) < 4 && Math.abs(tileY - center) < 4) continue
      if (Math.max(Math.abs(tileX - center), Math.abs(tileY - center)) > near) continue
      if (occupied.has(key)) continue
      if (wet(tileX, tileY)) continue
      occupied.add(key)
      return { tileX, tileY }
    }
  }

  const placements = []
  const place = (prefix, index, defId, extra = {}, near = size) => {
    const { tileX, tileY } = free(near)
    placements.push({ id: `${prefix}-${index}`, layerId: 'layer_hero', tileX, tileY, defId, ...extra })
    return { tileX, tileY }
  }
  for (let i = 0; i < opts.props; i++) place('prop', i, rng.next() < 0.4 ? 'tree' : 'bush')
  for (let i = 0; i < opts.people; i++) {
    const at = free()
    occupied.delete(`${at.tileX},${at.tileY}`)
    const spot = place('npc', i, 'villager', {})
    placements[placements.length - 1].overrides = {
      name: `Villager ${i + 1}`,
      components: [
        {
          type: 'npc-route',
          behavior: 'wander',
          waypoints: route(rng, size, spot.tileX, spot.tileY, 3),
          facing: 'down',
        },
      ],
    }
  }
  for (let i = 0; i < opts.hostiles; i++) {
    const spot = place('hostile', i, 'goblin', {}, opts.chasing ? CHASE_RING : size)
    placements[placements.length - 1].overrides = {
      components: [{ type: 'npc-route', waypoints: route(rng, size, spot.tileX, spot.tileY, 4), facing: 'down' }],
    }
  }

  const map = {
    id: 'large-map',
    name: 'Large map (bench)',
    version: '1.0.0',
    tileWidth: 16,
    tileHeight: 16,
    columns: size,
    rows: size,
    spriteSets: [{ id: 'garden', path: '../spritesets/garden.json', type: 'spriteset', firstGid: 1 }],
    layers: [
      {
        id: 'layer_ground',
        name: 'Ground',
        visible: true,
        plane: 'ground',
        sprites: scatterLayer(rng, size, opts.fillGround, GROUND_TILES),
      },
      {
        id: 'layer_hero',
        name: 'Hero',
        visible: true,
        plane: 'hero',
        sprites: scatterLayer(rng, size, opts.fillHero, OVERLAY_TILES),
      },
      {
        id: 'layer_overlay',
        name: 'Overlay',
        visible: true,
        plane: 'overlay',
        sprites: scatterLayer(rng, size, opts.fillOverlay, OVERLAY_TILES),
      },
    ],
    objectPlacements: placements,
    ...(opts.mood ? { mood: opts.mood } : {}),
    ...(opts.zones > 0 ? { zones: buildZones(opts) } : {}),
    editorData: { atlasX: 0, atlasY: 0 },
  }
  if (opts.water > 0) {
    map.layers = flood(map.layers, wet)
  }
  if (opts.flowers > 0) map.layers = meadow(map.layers, opts)
  return map
}

function buildProject(opts) {
  const center = Math.floor(opts.size / 2) * 16
  const reference = (id, category) => ({ id, path: `./spritesets/${id}.json`, type: 'spriteset', category })
  const project = {
    version: '1.0.0',
    id: 'large-map-bench',
    name: 'Large map (bench)',
    startup: { initialMapId: 'large-map', initialX: center, initialY: center, initialDirection: 'down' },
    maps: [{ id: 'large-map', name: 'Large map', path: './maps/large-map.json', type: 'map', category: 'overworld' }],
    mapCategories: [{ id: 'overworld', name: 'Overworld Maps' }],
    spriteSets: [
      reference('garden', 'environments'),
      reference('people-granny', 'characters'),
      reference('people-child', 'characters'),
    ],
    properties: { gameTitle: 'Large map (bench)', author: 'generated', version: '0.0.0', defaultTileSize: 16 },
    entityLibrary: buildEntityLibrary(opts),
    playerActorId: 'hero',
    gameSystems: { 'combat-action': { enabled: true } },
  }
  if (opts.mood) project.gameSystems.atmosphere = { enabled: true }
  if (opts.water > 0) {
    project.gameSystems.swimming = { enabled: true }
  }
  return project
}

/** Structural checks that need no engine; the engine validators run in `validateWithEngine`. */
function selfCheck(project, map) {
  const fail = (msg) => {
    throw new Error(`generated project is inconsistent: ${msg}`)
  }
  const library = new Set(project.entityLibrary.map((d) => d.id))
  const layers = new Map(map.layers.map((l) => [l.id, l]))
  const seen = new Set()
  for (const p of map.objectPlacements) {
    if (seen.has(p.id)) fail(`duplicate placement id ${p.id}`)
    seen.add(p.id)
    if (!library.has(p.defId)) fail(`placement ${p.id} → unknown def ${p.defId}`)
    if (layers.get(p.layerId)?.plane !== 'hero') fail(`placement ${p.id} is not on the hero plane`)
    if (p.tileX < 0 || p.tileY < 0 || p.tileX >= map.columns || p.tileY >= map.rows) fail(`${p.id} out of bounds`)
  }
  for (const layer of map.layers) {
    for (const s of layer.sprites) {
      if (s.x < 0 || s.y < 0 || s.x >= map.columns || s.y >= map.rows) fail(`${layer.id} sprite out of bounds`)
    }
  }
}

/** Run the engine's own format validators; never skipped silently. */
function validateWithEngine(projectPath) {
  const runner = join(HERE, 'validate-project.mjs')
  const result = spawnSync('node', [runner, projectPath], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`engine validation failed:\n${result.stdout}${result.stderr}`)
  process.stderr.write(result.stdout)
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const rng = makeRng(opts.seed)
  const out = resolve(opts.out ?? mkdtempSync(join(tmpdir(), `pixelrpg-large-map-s${opts.seed}-`)))
  if (/(^|\/)games(\/|$)/.test(out) && out.startsWith(resolve(HERE, '../..'))) {
    throw new Error('refusing to write into games/ — every folder there ships')
  }

  const map = buildMap(opts, rng)
  const project = buildProject(opts)
  selfCheck(project, map)

  mkdirSync(join(out, 'maps'), { recursive: true })
  mkdirSync(join(out, 'spritesets'), { recursive: true })
  for (const id of SPRITESETS) {
    for (const ext of ['json', 'png']) {
      copyFileSync(join(SOURCE, 'spritesets', `${id}.${ext}`), join(out, 'spritesets', `${id}.${ext}`))
    }
  }
  const projectPath = join(out, 'game-project.json')
  writeFileSync(join(out, 'maps/large-map.json'), `${JSON.stringify(map)}\n`)
  writeFileSync(projectPath, `${JSON.stringify(project, null, 2)}\n`)

  if (opts.moving !== 'none') {
    const path = join(out, 'spritesets/garden.json')
    const sheet = JSON.parse(readFileSync(path, 'utf8'))
    setMoving(map.layers, sheet, opts.moving)
    writeFileSync(path, `${JSON.stringify(sheet)}\n`)
    writeFileSync(join(out, 'maps/large-map.json'), `${JSON.stringify(map)}\n`)
  }

  const count = (plane) => map.layers.find((l) => l.plane === plane).sprites.length
  process.stderr.write(
    `seed ${opts.seed}: ${opts.size}×${opts.size} · tiles ground ${count('ground')} / hero ${count('hero')} / overlay ${count('overlay')}` +
      ` · placements ${map.objectPlacements.length} (${opts.props} props, ${opts.people} people, ${opts.hostiles} hostiles)\n`,
  )
  if (opts.validate) validateWithEngine(projectPath)
  process.stdout.write(`${projectPath}\n`)
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`)
  process.exit(1)
})
