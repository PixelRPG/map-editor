/** What changes in a run without anybody being told: whoever comes to a scene after it has it, and nobody is sent away for it. */

import { describe, expect, it } from '@gjsify/unit'
import { GameSaveStateComponent, PlacementIdComponent, StatsRuntimeComponent } from '../components/index.ts'
import type { GameMarks } from '../play-line/game-marks.ts'
import { READY_KIND, SCENE_KIND, type SceneWord, SHEET_KIND } from '../play-line/messages.ts'
import type { Onlooker } from '../play-line/onlooker.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { heroOf } from '../services/heroes.ts'
import { livingMaps } from '../services/scene-life.ts'
import { applyEntityUpsert } from '../sync/project-operations.ts'
import type { SpriteSetData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { mapEventsOf } from '../utils/engine-bus.ts'
import { SessionState } from '../utils/session-state.ts'
import { friendBefore, guard, speaks, thing } from './library-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST } from './two-devices-rig.ts'

const sheet = (name: string) =>
  ({
    version: '1.0.0',
    id: 'coat',
    name,
    spriteWidth: 1,
    spriteHeight: 1,
    columns: 1,
    rows: 1,
    // Nothing is cut out without a screen, and as many as before is what nobody is told.
    sprites: [],
  }) as unknown as SpriteSetData

const still = { ...sheet('Coat'), sprites: [{ id: 0, col: 0, row: 0 }] } as SpriteSetData
const shining: SpriteSetData = {
  ...still,
  sprites: [
    {
      ...still.sprites[0],
      moves: {
        steps: [
          { id: 'picture', duration: 900 },
          { id: 'k-1', duration: 200, x: 0, y: 0, colours: { a: '#fff2b0' }, rows: ['a'] },
        ],
      },
    },
  ],
}

/** Both have a sheet the leader drew in the run. */
async function withSheet() {
  const rig = await friendBefore(speaks('Hi'))
  let latest = sheet('v1')
  rig.data.spriteSets = [
    ...rig.data.spriteSets,
    { id: 'coat', path: 'spritesets/coat.json', type: 'spriteset', firstGid: 1 },
  ]
  const change = async (name: string) => {
    latest = sheet(name)
    void rig.engine.spriteSetsChanged('coat', () => latest)
    await rig.pass(300)
  }
  await change('v1')
  // It was read from its file, which there is none of here.
  await rig.engine.gameProjectResource?.takeSheet('coat', latest, null)
  const theirs = () => rig.guest.game.engine.gameProjectResource?.spriteSets.get('coat')?.data as SpriteSetData
  let { along } = rig
  return {
    ...rig,
    /** They have the picture already, so nobody is told. */
    change,
    theirs,
    get problem() {
      return along.problem
    },
    /** The friend asks for the run once more, as after their page was loaded anew. */
    async comeAnew(): Promise<Onlooker> {
      along = rig.guest.game.engine.together.playAlong(rig.line.guest)
      await rig.pass(1500)
      return along
    },
  }
}

const gameOf = (engine: object) =>
  (engine as { together: { game: { marks(mapId: string, homes: readonly string[]): GameMarks } } }).together.game

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('what changes in a run and nobody is told', async () => {
    await it('is there for a friend who comes after it, who had it as it was before', async () => {
      const rig = await withSheet()
      await rig.comeAnew()
      await rig.change('v2')
      expect(rig.theirs().name).toBe('v1')
      await rig.comeAnew()
      expect([rig.theirs().name, rig.problem]).toStrictEqual(['v2', null])
    })

    await it('sends no friend away who has an even older one', async () => {
      const rig = await withSheet()
      await rig.comeAnew()
      await rig.change('v2')
      // Whoever reads their own copy each time has the old one each time.
      for (let i = 0; i < 2; i++) {
        rig.theirs().name = 'v0'
        const along = await rig.comeAnew()
        expect([rig.theirs().name, along.problem, along.isLooking]).toStrictEqual(['v2', null, true])
      }
    })

    await it('is brought once to somebody who asks for it without end', async () => {
      const rig = await withSheet()
      let scene = 0
      const brought: unknown[] = []
      rig.line.guest.events.on('message', ({ kind, payload }) => {
        if (kind === SCENE_KIND) scene = (payload as SceneWord).scene
        if (kind === SHEET_KIND) brought.push(payload)
      })
      await rig.comeAnew()
      brought.length = 0
      for (let i = 0; i < 5; i++) {
        rig.line.guest.send({
          kind: READY_KIND,
          payload: { scene, lacks: { game: false, maps: [], sheets: ['coat'] } },
        })
        await rig.pass(300)
      }
      expect(brought.length).toBe(1)
    })

    await it('comes each time a friend is back on a map they were brought something for before', async () => {
      const rig = await withSheet()
      for (const name of ['v2', 'v3', 'v4']) {
        await rig.goTo('cave')
        await rig.change(name)
        await rig.goTo('room')
        expect([name, rig.theirs().name, rig.problem, rig.guest.game.engine.currentMapId]).toStrictEqual([
          name,
          name,
          null,
          'room',
        ])
        // And they play there.
        expect(rig.hero(rig.guest, GUEST)).not.toBe(null)
      }
    })

    await it('is waited for when they come straight back, before they have seen the other map', async () => {
      const rig = await withSheet()
      // Their first visit to this room is over, and the sheet is another one since.
      await rig.change('v2')
      await rig.pass(300)
      const game = rig.leader.game.scene().engine
      const isOn = (mapId: string) =>
        livingMaps(game).some((map) => heroOf(map, GUEST) && (map as MapScene).mapResource.mapData.id === mapId)
      for (const targetMapId of ['cave', 'room']) {
        const from = livingMaps(game).find((map) => heroOf(map, GUEST))
        const door = { targetMapId, targetTileX: 6, targetTileY: 6, playerId: GUEST }
        if (from) mapEventsOf(from)?.emit(EngineEvent.TELEPORT_REQUESTED, door)
        for (let i = 0; i < 200 && !isOn(targetMapId); i++) await rig.pass(16)
      }
      await rig.pass(3000)
      expect([rig.theirs().name, rig.problem, rig.along.isLooking]).toStrictEqual(['v2', null, true])
    })

    await it('may be the map a friend of theirs comes from, which a second builder changed', async () => {
      const rig = await friendBefore(speaks('Hi'))
      await rig.goTo('cave')
      await rig.goTo('room')
      const store = SessionState.get(rig.leader.game.scene(), GameSaveStateComponent)
      store?.commit(({ players }) => {
        players[GUEST].friend = { mapId: 'cave', placementId: 'bo', entityId: 'bo', following: true } as never
      })
      const anew = () => rig.guest.game.engine.together.playAlong(rig.line.guest)
      let along = anew()
      await rig.pass(1500)
      const cave = rig.engine.gameProjectResource?.maps.get('cave')?.mapData
      if (cave) cave.objectPlacements = [{ id: 'new', defId: 'thing', layerId: 'ground', tileX: 1, tileY: 1 }]
      along = anew()
      await rig.pass(1500)
      const marks = [rig.leader, rig.guest].map(({ game }) => gameOf(game.engine).marks('cave', []).maps.cave)
      expect([marks[1] === marks[0], along.problem]).toStrictEqual([true, null])
    })
  })

  await describe('a step drawn on a picture in a run', async () => {
    await it('is there for a friend after the next door, also on a figure whose sheet no map has', async () => {
      const rig = await friendBefore(speaks('Hi'))
      for (const { game } of [rig.leader, rig.guest])
        await game.engine.gameProjectResource?.takeSheet('coat', still, null)
      // Nothing is cut out without a screen, and a sheet with more pictures than before would cross at once.
      Object.assign(rig.engine.gameProjectResource?.spriteSets.get('coat') ?? {}, { sprites: { 0: {} } })
      await rig.goTo('cave')
      void rig.engine.pictureChanged('coat', () => shining)
      await rig.pass(500)
      const moves = () => rig.guest.game.engine.gameProjectResource?.spriteSets.get('coat')?.data?.sprites[0]?.moves
      const atOnce = moves()
      await rig.goTo('room')
      expect([atOnce, moves(), rig.along.problem]).toStrictEqual([undefined, shining.sprites[0].moves, null])
    })
  })

  await describe('a friend who only looks on while the leader builds alone', async () => {
    await it('has what is changed in the library', async () => {
      const rig = await friendBefore(speaks('Hi'))
      rig.leave()
      await rig.pass(300)
      const line = rig.newLine()
      rig.engine.together.lead(line.host)
      const on = rig.guest.game.engine.together.lookOn(line.guest)
      await rig.pass(1500)
      expect([on.plays, on.isLooking]).toStrictEqual([null, true])
      await rig.edit((data) => void applyEntityUpsert(data, thing(guard(4))))
      const hearts = [rig.leader, rig.guest].map(
        ({ game }) =>
          game
            .scene()
            .world.entities.find((one) => one.isActive && one.get(PlacementIdComponent)?.id === 'thing')
            ?.get(StatsRuntimeComponent)?.hp,
      )
      expect([hearts, on.problem]).toStrictEqual([[4, 4], null])
    })
  })
}
