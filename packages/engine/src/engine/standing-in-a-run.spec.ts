/**
 * Everybody stands on the same line in a played project: hero, people, enemies
 * and friends, however tall their picture is. Read off where it is drawn.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Graphic, Logger, vec } from 'excalibur'
import { PlacementIdComponent } from '../components/index.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { CharacterAnimation, EntityDefinition } from '../types/data/index.ts'
import { REQUIRED_ROLES } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const TILE = 16
const ROW = 5

/** A sprite without an image, `tall` px high. */
class Tall extends Graphic {
  constructor(private readonly tall: number) {
    super({ width: TILE, height: tall })
  }
  clone(): Tall {
    return new Tall(this.tall)
  }
  protected _drawImage(): void {}
}
const roles = REQUIRED_ROLES.map((id, i) => ({ id, frames: [{ spriteId: i, duration: 100 }] })) as CharacterAnimation[]
const sheet = (tall: number, characterAnimations?: CharacterAnimation[]) =>
  ({
    data: { id: 's', sprites: [], spriteWidth: TILE, spriteHeight: tall, characterAnimations },
    sprites: Object.fromEntries(REQUIRED_ROLES.map((_, i) => [i, new Tall(tall)])),
    animations: {},
  }) as unknown as SpriteSetResource

const visual = (spriteSetId: string) => ({ type: 'visual', spriteSetId, spriteId: 0 })
const talk = { type: 'trigger', on: 'action-button' }

/** The hero, 32 px tall, on (2, 5) and `it`, whose picture is `tall` px high, beside them. */
async function play(tall: number, components: unknown[], { figure = true, water = false } = {}) {
  Logger.getInstance().clearAppenders()
  const game = await open((maps) => {
    Object.assign(maps.room, { columns: 12, rows: 12 })
    maps.room.layers[0].plane = 'hero'
    const cells = water ? Array.from({ length: 144 }, (_, i) => [i % 12, Math.floor(i / 12)]) : []
    maps.room.layers[0].sprites = cells.map(([x, y]) => ({ x, y, spriteSetId: 'tiles', spriteId: 0 }))
  })
  const sets = (game.engine as unknown as { loader: { resource: { spriteSetResources: Map<string, unknown> } } }).loader
    .resource.spriteSetResources
  sets.set('hero', sheet(32, roles))
  sets.set('it', sheet(tall, figure ? roles : undefined))
  sets.set('tiles', {
    data: { id: 'tiles', sprites: [{ id: 0, tileProperties: { surface: 'water' } }] },
    sprites: {},
    animations: {},
  })
  const add = (id: string, parts: unknown[]) =>
    applyEntityUpsert(game.data, { id, name: id, components: parts } as unknown as EntityDefinition)
  add('spawn', [{ type: 'spawn-point', spawnId: 'player' }])
  add('h1', [visual('hero'), { type: 'movement', tilesPerSec: 6 }])
  add('it', [visual('it'), ...components])
  applyGameSystemsSet(game.data, {
    'combat-action': { enabled: true },
    companion: { enabled: true },
    swimming: { enabled: true },
  })
  game.maps.room.objectPlacements = [
    { ...place('spawn', 2), tileY: ROW },
    { ...place('it', 3), tileY: ROW },
  ]
  await game.engine.loadMap('room')
  game.engine.setRuntimeMode(true)
  game.frame(3)
  const it = () => game.entities().find((e) => e.get(PlacementIdComponent)?.id === 'it' && e.isActive) as Actor
  return { ...game, it, hero: game.heroes()[0] as Actor }
}

/** The upper and lower edge of what is drawn, in px from the top of row 5, the way Excalibur places a picture. */
function drawn({ pos, graphics }: Actor): { top: number; bottom: number } {
  const height = graphics.current?.height ?? 0
  const top = pos.y - ROW * TILE - height * graphics.anchor.y + (graphics.currentOptions?.offset?.y ?? 0)
  return { top, bottom: top + height }
}
const person = [{ type: 'movement', tilesPerSec: 3 }, talk]
const enemy = [{ type: 'hostile', behaviour: 'stationary', aggroTiles: 4, contactDamage: 0 }, { type: 'hurtbox' }]

export default async () => {
  await describe('where everybody stands', async () => {
    if (!DOM_AVAILABLE) return

    await it('is one line for the hero and for whoever is taller than a tile', async () => {
      for (const tall of [24, 32, 48]) {
        for (const components of [person, enemy, [talk]]) {
          const game = await play(tall, components)
          const hero = drawn(game.hero)
          expect([tall, drawn(game.it())]).toStrictEqual([tall, { top: hero.bottom - tall, bottom: hero.bottom }])
          // Level with each other, neither is in front.
          expect(game.it().z).toBe(game.hero.z)
        }
      }
    })

    await it('is where it was for one no taller than a tile, and for a tall thing', async () => {
      for (const tall of [12, 16]) {
        const { top, bottom } = drawn((await play(tall, person)).it())
        expect([top, bottom]).toStrictEqual([(TILE - tall) / 2, (TILE + tall) / 2])
      }
      const door = await play(32, [{ type: 'collision' }, talk], { figure: false })
      expect(drawn(door.it())).toStrictEqual({ top: -8, bottom: 24 })
    })

    await it('leaves the tile somebody is on, and one who looks level can be talked to', async () => {
      const game = await play(32, person)
      const { pos } = game.it()
      expect([pos.x, pos.y]).toStrictEqual([3.5 * TILE, (ROW + 0.5) * TILE])
      const fired: number[] = []
      game.engine.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId }) => void fired.push(entityId))
      game.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, {
        playerId: 'local',
        tileX: 2,
        tileY: ROW,
        facing: 'right',
      })
      expect(fired).toStrictEqual([game.it().id])
    })

    await it('stays the same line when a person comes along', async () => {
      const game = await play(32, person)
      game.engine.mapEvents?.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId: game.it().id, playerId: 'local' })
      game.hero.pos = game.hero.pos.sub(vec(TILE, 0))
      game.frame(2)
      expect(drawn(game.it()).bottom).toBe(drawn(game.hero).bottom)
      game.hero.pos = game.hero.pos.sub(vec(TILE / 2, 0))
      game.frame(60)
      expect(drawn(game.it()).bottom).toBe(drawn(game.hero).bottom)
    })

    await it('keeps the head where it was when a friend swims', async () => {
      const game = await play(32, person, { water: true })
      const { top } = drawn(game.it())
      game.engine.mapEvents?.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId: game.it().id, playerId: 'local' })
      game.hero.pos = game.hero.pos.sub(vec(TILE, 0))
      game.frame(60)
      expect(drawn(game.it()).top).toBe(top)
      expect(drawn(game.it())).toStrictEqual(drawn(game.hero))
    })
  })
}
