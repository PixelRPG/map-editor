/**
 * Every system of a run says whether it `shows`, `senses` or `decides`, and a scene that
 * only looks on is safe: whatever its player does and whatever it hears, the
 * save record stays as it is and nothing is said that only the leader may say.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { type EventEmitter, Keys } from 'excalibur'

import {
  emptyPlayerRecord,
  type GameSaveRecord,
  GameSaveStateComponent,
} from '../components/game-save-state.component.ts'
import {
  ActionRunComponent,
  AskStateComponent,
  DialogueStateComponent,
  EnemyHeartsComponent,
  HitBlinkComponent,
  HostileComponent,
  InnComponent,
  LungeComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { type GameSystemRuntimeContext, SYSTEM_KINDS } from '../game-systems/game-system-spec.ts'
import { BUILT_IN_GAME_SYSTEMS } from '../game-systems/registry.ts'
import { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import type { GameProjectData, MapData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, read } from '../utils/shipped-game.fixture.ts'

const GAME = 'harvest'
const KEYS = [Keys.Left, Keys.Right, Keys.Up, Keys.Down, Keys.Enter, Keys.X, Keys.Escape, Keys.P]
/** Five seconds on each map. */
const FRAMES = 300

/** What a scene that looks on may say: where its own hero is and what that means here, and what its player asks for. */
const MAY_SAY: readonly string[] = [
  EngineEvent.PLAYER_ARRIVED,
  EngineEvent.PLAYER_TILE_CHANGED,
  EngineEvent.PLAYER_FACING_CHANGED,
  EngineEvent.PLAYER_ACTION_PRESSED,
  EngineEvent.WALKED_ONTO_TILE,
  EngineEvent.WAY_BLOCKED,
  EngineEvent.POINTER_TAP,
  // Their own menu, which stops nobody.
  EngineEvent.MENU_REQUESTED,
  EngineEvent.MENU_OPENED,
  EngineEvent.MENU_ROW_PICKED,
  EngineEvent.MENU_CLOSED,
  // Asked of whoever leads.
  EngineEvent.BAG_ROW_PICKED,
  EngineEvent.SKIP_REQUESTED,
]

type Visit = Awaited<ReturnType<typeof open>>

/** Everything that is said on the bus from now on. */
function listenIn({ events }: Visit): Set<string> {
  const said = new Set<string>()
  const emit = events.emit.bind(events) as (type: string, event?: unknown) => void
  ;(events as { emit: unknown }).emit = (type: string, event?: unknown) => {
    said.add(type)
    emit(type, event)
  }
  return said
}

/** Somebody who presses whatever comes to their mind, the same each time. */
function playAbout({ held, frame }: Visit, frames: number): void {
  let seed = 7
  for (let i = 0; i < frames; i++) {
    if (i % 12 === 0) {
      held.clear()
      seed = (seed * 1103515245 + 12345) % 2147483648
      held.add(KEYS[seed % 4])
      if (i % 24 === 0) held.add(KEYS[4 + ((seed >> 8) % 4)])
    }
    frame()
  }
  held.clear()
}

const press = ({ held, frame }: Visit, key: Keys, times: number): void => {
  for (let i = 0; i < times; i++) {
    held.add(key)
    frame(2)
    held.clear()
    frame(2)
  }
}

const recordOf = ({ scene }: Visit) => JSON.stringify(SessionState.get(scene, GameSaveStateComponent)?.record)

/** The systems a map brings with every game system there is. */
function kindsIn(looksOn: boolean): (string | undefined)[] {
  const events = { on: () => ({ close: () => {} }), emit: () => {} } as unknown as EventEmitter<EngineEventMap>
  const map = read<MapData>(`${GAME}/maps/kitchen.json`)
  const mapResource = new MapResource('kitchen.json', { headless: true })
  Object.assign(mapResource as unknown as Record<string, unknown>, { _mapData: map, spriteSetResources: new Map() })
  const scene = new MapScene(mapResource, events, {
    gameSystems: Object.values(BUILT_IN_GAME_SYSTEMS),
    looksOn: looksOn ? { plays: 'me', watches: null } : undefined,
  })
  return scene.world.systemManager.systems.map((system) => (system as { kind?: string }).kind)
}

export default async () => {
  await describe('what a system of a run is there for', async () => {
    await it('is said by every one of them', async () => {
      const ctx = { mapResource: {}, events: {}, entityLibrary: [], saves: {}, localPlayerId: 'me', config: {} }
      const silent = Object.values(BUILT_IN_GAME_SYSTEMS).flatMap((spec) =>
        spec
          .runtime(ctx as unknown as GameSystemRuntimeContext)
          .filter(({ kind }) => !SYSTEM_KINDS.includes(kind))
          .map(
            (system) =>
              `${system.constructor.name} of "${spec.id}" does not say its kind: add "public readonly kind = 'shows'" if the run would not go on without it, 'senses' if it is only for the eyes, ears and hands of whoever sees the map, or 'decides' if only the device that leads the run does it`,
          ),
      )
      expect(silent.join('\n')).toBe('')
    })

    if (!DOM_AVAILABLE) return

    await it('keeps the ones that decide out of a map that looks on', async () => {
      const leads = kindsIn(false)
      const looks = kindsIn(true)
      expect(leads).toContain('decides')
      expect(looks).not.toContain('decides')
      expect(looks.filter(Boolean)).toStrictEqual(leads.filter((kind) => kind && kind !== 'decides'))
    })
  })

  if (!DOM_AVAILABLE) return

  await describe('a scene that only looks on', async () => {
    const { maps } = read<GameProjectData>(`${GAME}/game-project.json`)

    await it('changes nothing in the save record and decides nothing, on every map', async () => {
      for (const { id } of maps) {
        const visit = await open(GAME, { mapId: id, looksOn: true })
        const before = recordOf(visit)
        const said = listenIn(visit)
        const { x, y } = visit.player().pos
        playAbout(visit, FRAMES)
        // Its own hero did walk, or the rest would prove nothing.
        const { pos } = visit.player()
        expect(`${id}: ${pos.x !== x || pos.y !== y || said.has(EngineEvent.PLAYER_FACING_CHANGED)}`).toBe(
          `${id}: true`,
        )
        expect(recordOf(visit)).toBe(before)
        expect([id, ...[...said].filter((type) => !MAY_SAY.includes(type))]).toStrictEqual([id])
      }
    })

    await it('is where the same keys do change the record of whoever leads', async () => {
      const visit = await open(GAME, { mapId: 'village' })
      const before = recordOf(visit)
      playAbout(visit, FRAMES)
      expect(recordOf(visit)).not.toBe(before)
    })

    await it('shows what it is told and still writes nothing', async () => {
      /** What becomes of a hero with a can in the bag, a cake that is done and all that a leader may tell. */
      const tellAll = async (looksOn: boolean) => {
        const visit = await open(GAME, { mapId: 'inn', looksOn })
        visit.frame(3)
        const store = SessionState.get(visit.scene, GameSaveStateComponent)
        store?.commit(({ world, players }) => {
          Object.assign(world.flags, { 'cake-begun': true, 'cake-dough': true, 'feast-cake-done': true })
          players.me ??= emptyPlayerRecord()
          players.me.bag['watering-can'] = 1
        })
        const before = recordOf(visit)
        const hero = visit.player()
        const innkeeper = visit.scene.world.entities.find((entity) => entity.has(InnComponent))
        if (!innkeeper) throw new Error('nobody keeps the inn')
        const tell = visit.events.emit.bind(visit.events)
        const live = hero.get(StatsRuntimeComponent)
        const hearts = live?.hp
        tell(EngineEvent.DAMAGE_DEALT, { target: named(hero), amount: 1 })
        const isHurt = live?.hp !== hearts
        tell(EngineEvent.HEAL_REQUESTED, { amount: 'full', playerId: 'me' })
        tell(EngineEvent.EXPERIENCE_GAINED, { playerId: 'me', amount: 1 })
        tell(EngineEvent.THING_REMOVED, { placementId: 'p-somebody' })
        tell(EngineEvent.MOOD_CHANGE_REQUESTED, { mood: 'evening' })
        tell(EngineEvent.MUSIC_CHANGE_REQUESTED, { music: null })
        tell(EngineEvent.INVENTORY_CHANGED, { playerId: 'me', itemId: 'watering-can', qty: 1, total: 1 })
        tell(EngineEvent.TRIGGER_FIRED, { entityId: innkeeper.id, by: 'action-button', playerId: 'me' })
        const isServed = innkeeper.has(ActionRunComponent)
        visit.frame(60)
        const after = JSON.parse(recordOf(visit) ?? '{}') as GameSaveRecord
        const { world, players } = after
        return {
          isSame: recordOf(visit) === before,
          isHurt,
          isServed,
          exp: live?.exp,
          removed: world.removedThings,
          mood: world.mapMood?.inn,
          music: world.mapMusic?.inn,
          holds: players.me.equipped.hand,
          tasks: (players.me.doneTasks ?? []).includes('feast-cake'),
        }
      }
      expect(await tellAll(true)).toStrictEqual({
        isSame: true,
        isHurt: false,
        isServed: false,
        exp: 0,
        removed: [],
        mood: undefined,
        music: undefined,
        holds: undefined,
        tasks: false,
      })
      // Whoever leads does all of it, or the lines above would prove nothing.
      expect(await tellAll(false)).toStrictEqual({
        isSame: false,
        isHurt: true,
        isServed: true,
        exp: 1,
        removed: ['p-somebody'],
        mood: 'evening',
        music: null,
        holds: 'watering-can',
        tasks: true,
      })
    })

    await it('ends what a fight shows', async () => {
      const visit = await open(GAME, { mapId: 'glasshouse', looksOn: true })
      visit.frame(3)
      const { scene, events } = visit
      const enemy = scene.world.entities.find((entity) => entity.has(HostileComponent))
      if (!enemy) throw new Error('nobody to fight in the glasshouse')
      const hero = visit.player()
      events.emit(EngineEvent.ATTACK_SWUNG, { playerId: 'me' })
      events.emit(EngineEvent.DAMAGE_DEALT, { target: named(enemy), amount: 1, source: named(hero) })
      const shown = () => [hero.has(LungeComponent), enemy.has(HitBlinkComponent), enemy.has(EnemyHeartsComponent)]
      expect(shown()).toStrictEqual([true, true, true])
      visit.frame(120)
      expect(shown()).toStrictEqual([false, false, false])
    })

    await it('lets the player read, and leaves the text on screen until the leader closes it', async () => {
      const visit = await open(GAME, { mapId: 'village', looksOn: true })
      visit.frame(3)
      const said = listenIn(visit)
      const box = () => SessionState.get(visit.scene, DialogueStateComponent)
      visit.events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'word '.repeat(80) })
      visit.frame()
      press(visit, Keys.Enter, 20)
      expect(box()?.page).toBe((box()?.pages.length ?? 0) - 1)
      expect(said.has(EngineEvent.DIALOGUE_CLOSED)).toBe(false)
      visit.events.emit(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
      expect(box()).toBeNull()
    })

    await it('shows a question and gives no answer', async () => {
      const visit = await open(GAME, { mapId: 'village', looksOn: true })
      visit.frame(3)
      const said = listenIn(visit)
      const options = [
        { id: 'yes', label: 'Yes' },
        { id: 'no', label: 'No' },
      ]
      visit.events.emit(EngineEvent.ASK_REQUESTED, { prompt: 'Sure?', options, cancelId: 'no' })
      visit.frame()
      press(visit, Keys.Enter, 10)
      press(visit, Keys.Escape, 2)
      visit.events.emit(EngineEvent.POINTER_TAP, {
        screenPos: { x: 320, y: 300 },
      } as EngineEventMap[EngineEvent.POINTER_TAP])
      visit.events.emit(EngineEvent.ASK_LEAVE_REQUESTED, {})
      visit.frame(2)
      expect(SessionState.get(visit.scene, AskStateComponent)?.ids).toStrictEqual(['yes', 'no'])
      expect(said.has(EngineEvent.ASK_ANSWERED)).toBe(false)
    })
  })
}
