/** Somebody draws on a picture, or gives a map other music and another mood, while a friend plays on another device. */

import { describe, expect, it } from '@gjsify/unit'
import { FILE_WANT_KIND, MAX_SENT_FILE_BYTES } from '../play-line/file-pieces.ts'
import { MAX_PICTURE_LENGTH, type SheetWord } from '../play-line/game-words.ts'
import { EDIT_KIND, SHEET_KIND } from '../play-line/messages.ts'
import { MAP_AIR } from '../play-line/map-air.ts'
import type { SpriteSetData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { base64ToBytes } from '../utils/base64.ts'
import { friendBefore, speaks } from './library-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'

const RED = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const BLUE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const COAT = {
  version: '1.0.0',
  id: 'coat',
  name: 'Coat',
  image: { id: 'coat', path: 'coat.png', type: 'image' },
  spriteWidth: 1,
  spriteHeight: 1,
  columns: 1,
  rows: 1,
  sprites: [{ id: 0, col: 0, row: 0 }],
} as unknown as SpriteSetData

/** Both have the coat in red. */
async function drawing() {
  const files: { now: Uint8Array } = { now: base64ToBytes(RED) }
  const rig = await friendBefore(speaks('Hi'), {
    onOpened: ({ engine }, isLeader) => {
      if (isLeader) Object.assign((engine as unknown as { loader: object }).loader, { hostPicture: () => files.now })
    },
  })
  for (const { game } of [rig.leader, rig.guest])
    await game.engine.gameProjectResource?.takeSheet('coat', COAT, `data:image/png;base64,${RED}`)
  const sheets: SheetWord[] = []
  const listen = (events: typeof rig.line.guest.events) =>
    events.on('message', ({ kind, payload }) => {
      if (kind === SHEET_KIND) sheets.push(payload as SheetWord)
    })
  listen(rig.line.guest.events)
  const tooLarge: string[] = []
  rig.engine.events.on(EngineEvent.WAITS_FOR_NEXT_RUN, ({ what }) => void tooLarge.push(what))
  return {
    ...rig,
    sheets,
    tooLarge,
    listen,
    /** A stroke ends, as the maker says it. */
    draw(picture: string | Uint8Array) {
      files.now = typeof picture === 'string' ? base64ToBytes(picture) : picture
      void rig.engine.pictureChanged('coat', () => COAT)
    },
    /** The picture the friend has of it. */
    theirs() {
      const sheet = rig.guest.game.engine.gameProjectResource?.spriteSets.get('coat')
      const [image] = [...(sheet as unknown as { imageLoaders: Map<string, { path: string }> }).imageLoaders.values()]
      return image?.path.split(',')[1]
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a picture somebody draws on while a friend plays', async () => {
    await it('is there at the friend soon after the stroke, without the rest of the sheet', async () => {
      const rig = await drawing()
      rig.draw(BLUE)
      await rig.pass(300)
      expect([rig.theirs(), rig.sheets.map(({ data }) => data), rig.along.problem]).toStrictEqual([
        BLUE,
        [undefined],
        null,
      ])
    })

    await it('comes twice in a second at most, and as it is after the last stroke', async () => {
      const rig = await drawing()
      for (let stroke = 0; stroke < 15; stroke++) {
        rig.draw(stroke % 2 === 0 ? BLUE : RED)
        await rig.pass(70)
      }
      rig.draw(BLUE)
      await rig.pass(900)
      expect([rig.theirs(), rig.sheets.length <= 4, rig.along.problem]).toStrictEqual([BLUE, true, null])
    })

    await it('is there for a friend who was away for the stroke, and comes once', async () => {
      const rig = await drawing()
      rig.leave()
      await rig.pass(300)
      rig.draw(BLUE)
      await rig.pass(300)
      const line = rig.newLine()
      rig.sheets.length = 0
      rig.listen(line.guest.events)
      rig.engine.together.lead(line.host, { name: 'Fox', place: 1 })
      const along = rig.guest.game.engine.together.playAlong(line.guest)
      await rig.pass(2000)
      expect([rig.theirs(), along.problem, along.isLooking]).toStrictEqual([BLUE, null, true])
      rig.sheets.length = 0
      await rig.goTo('cave')
      await rig.goTo('room')
      expect([rig.sheets.length, along.problem]).toStrictEqual([0, null])
    })

    await it('stays as it was there when it is too large, and whoever draws hears that once in a run', async () => {
      const rig = await drawing()
      for (let stroke = 0; stroke < 3; stroke++) {
        rig.draw(new Uint8Array((MAX_PICTURE_LENGTH * 3) / 4 + 1))
        await rig.pass(700)
      }
      await rig.goTo('cave')
      await rig.goTo('room')
      expect([rig.theirs(), rig.tooLarge, rig.along.problem]).toStrictEqual([RED, ['picture'], null])
    })

    await it('tells of a sound that is too large as well, each once', async () => {
      const rig = await drawing()
      const { loader } = rig.engine as unknown as { loader: ProjectLoader }
      loader.sounds.fileOf = async () => new Uint8Array(MAX_SENT_FILE_BYTES + 1)
      for (let time = 0; time < 2; time++) {
        rig.draw(new Uint8Array((MAX_PICTURE_LENGTH * 3) / 4 + 1))
        rig.line.guest.send({ kind: FILE_WANT_KIND, payload: { path: 'song.ogg', from: 0 } })
        await rig.pass(700)
      }
      expect([...rig.tooLarge].sort()).toStrictEqual(['picture', 'sound'])
    })

    await it('changes nothing where the word for it is broken', async () => {
      const rig = await drawing()
      for (const payload of [null, {}, { id: 'coat' }, { id: 'coat', picture: 'https://example.org/a.png' }])
        rig.line.host.send({ kind: SHEET_KIND, payload })
      // Nobody here knows that one.
      rig.line.host.send({ kind: SHEET_KIND, payload: { id: 'hat', picture: BLUE } })
      await rig.pass(400)
      const { spriteSets } = rig.guest.game.engine.gameProjectResource ?? {}
      expect([rig.theirs(), spriteSets?.has('hat'), rig.along.problem]).toStrictEqual([RED, false, null])
    })
  })

  await describe('the walls of a picture while a friend plays', async () => {
    await it('are the same for the friend at once', async () => {
      const rig = await drawing()
      const solid = { ...COAT, sprites: [{ id: 0, col: 0, row: 0, colliders: [{ type: 'solid' }] }] }
      rig.engine.refreshTileSolidsForSpriteSet('coat', solid as unknown as SpriteSetData)
      await rig.pass(300)
      const theirs = rig.guest.game.engine.gameProjectResource?.spriteSets.get('coat')?.data
      expect([theirs?.sprites[0], rig.along.problem]).toStrictEqual([solid.sprites[0] as never, null])
    })
  })

  await describe('the music and the mood of a map while a friend plays', async () => {
    const give = (rig: Awaited<ReturnType<typeof friendBefore>>, mapId: string, air: object) => {
      Object.assign(rig.leader.game.maps[mapId], air)
      rig.engine.mapAirChanged(mapId)
    }
    const theirAir = (rig: Awaited<ReturnType<typeof friendBefore>>, mapId: string) => {
      const { music, mood } = rig.guest.game.engine.gameProjectResource?.maps.get(mapId)?.mapData ?? {}
      return { music, mood }
    }
    const AIR = { music: { soundId: 'wind' }, mood: 'night' }

    await it('are there at once, and the friend hears and sees of it without a step', async () => {
      const rig = await friendBefore(speaks('Hi'))
      let heard = 0
      rig.guest.game.scene().mapEvents.on(EngineEvent.MAP_AIR_CHANGED, () => void heard++)
      give(rig, 'room', AIR)
      await rig.pass(300)
      expect([theirAir(rig, 'room'), heard, rig.along.problem]).toStrictEqual([AIR, 1, null])
      give(rig, 'room', { music: undefined, mood: undefined })
      await rig.pass(300)
      expect(theirAir(rig, 'room')).toStrictEqual({ music: undefined, mood: undefined })
    })

    await it('are changed on a map nobody is on, and say nothing on the one the friend sees', async () => {
      const rig = await friendBefore(speaks('Hi'))
      await rig.goTo('cave')
      await rig.goTo('room')
      let heard = 0
      rig.guest.game.scene().mapEvents.on(EngineEvent.MAP_AIR_CHANGED, () => void heard++)
      give(rig, 'cave', AIR)
      await rig.pass(300)
      expect([theirAir(rig, 'cave'), heard, rig.along.problem]).toStrictEqual([AIR, 0, null])
    })

    await it('stay as they are where the word for them is broken', async () => {
      const rig = await friendBefore(speaks('Hi'))
      for (const payload of [{ mood: '../x' }, { music: 'wind' }, { music: { soundId: 7 } }])
        rig.line.host.send({ kind: EDIT_KIND, payload: { mapId: 'room', kind: MAP_AIR, payload, direction: 'apply' } })
      await rig.pass(300)
      expect([theirAir(rig, 'room'), rig.along.problem]).toStrictEqual([{ music: undefined, mood: undefined }, null])
    })
  })
}
