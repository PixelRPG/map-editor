/** Pictures of the harvest that move as a model says, and stand still again. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { PictureMovement, SpriteSetData } from '@pixelrpg/engine'
import { waysOf } from '@pixelrpg/gjs/picture-moves'
import { describe, expect, it, on } from '@gjsify/unit'

import { movesInGame } from '../../services/moves-in-game.ts'
import { stepsInGame } from '../../services/steps-in-game.ts'
import { benchAt, harvestCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import type { Pictures } from '../tool.ts'

const PATIENT = { timeout: 60_000 }

const sheetFile = (folder: string, id: string): string =>
  new TextDecoder().decode(GLib.file_get_contents(`${folder}/spritesets/${id}.json`)[1])
const movesIn = (folder: string, id: string) =>
  new Map<number, PictureMovement | undefined>(
    (JSON.parse(sheetFile(folder, id)) as SpriteSetData).sprites.map((sprite) => [sprite.id, sprite.moves]),
  )

/** A copy of the harvest, and a call that builds in it. */
async function gameToMove(pictures: Pictures = 'none') {
  const folder = harvestCopy()
  const bench = await benchAt(folder, pictures)
  const build = (input: object) => callTool(bench, 'build', input)
  return {
    folder,
    bench,
    build,
    move: (...changes: readonly object[]) => build({ why: 'It lives', changes }),
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('build: pictures that move', async () => {
      await it(
        'lets one of several tiles move, as its first tile says, and takes it back',
        async () => {
          const { folder, build, move } = await gameToMove()
          const before = sheetFile(folder, 'garden')
          const { text } = await move({ picture: 'garden:Sunflower', moves: 'glitters', speed: 'fast' })
          expect(text).toContain('Changed: garden:Sunflower glitters fast.')
          const moves = movesIn(folder, 'garden')
          expect([moves.get(180), moves.get(204)]).toStrictEqual([{ way: 'glitters', speed: 'fast' }, undefined])
          expect((await build({ undo: 'b1' })).isRefused).toBeFalsy()
          expect(sheetFile(folder, 'garden')).toBe(before)
        },
        PATIENT,
      )

      await it(
        'takes a whole pond in one call, with all its edges',
        async () => {
          const { folder, build, move } = await gameToMove()
          const before = movesIn(folder, 'garden')
          const flowing = () => [...movesIn(folder, 'garden').values()].filter((one) => one && 'way' in one)
          const swaying = flowing().length - 50
          const { text } = await move({ picture: 'garden:Pond', moves: 'flows', speed: 'slow' })
          expect(text).toContain('Changed: garden:Pond flows slowly, 50 pictures.')
          expect(flowing().filter((one) => one && 'speed' in one && one.speed === 'slow').length).toBe(50)
          expect((await move({ picture: 'garden:Pond', moves: false })).text).toContain('garden:Pond stands still')
          expect(flowing().length).toBe(swaying)
          await build({ undo: 'b2' })
          await build({ undo: 'b1' })
          expect([...movesIn(folder, 'garden')]).toStrictEqual([...before])
        },
        PATIENT,
      )

      await it(
        'takes nothing back where somebody chose another way since',
        async () => {
          const { folder, build, move } = await gameToMove()
          await move({ picture: 'garden#180', moves: 'glitters' })
          await move({ picture: 'garden#180', speed: 'slow' })
          const { text, isRefused } = await build({ undo: 'b1' })
          expect(isRefused).toBe(true)
          expect(text).toContain('how garden#180 moves')
          expect(movesIn(folder, 'garden').get(180)).toStrictEqual({ way: 'glitters', speed: 'slow' })
        },
        PATIENT,
      )

      await it(
        'leaves alone what somebody drew steps for, and says whom to ask',
        async () => {
          const { folder, move } = await gameToMove()
          const before = sheetFile(folder, 'glasshouse')
          for (const moves of ['glitters', false]) {
            const { text, isRefused } = await move({ picture: 'glasshouse#301', moves })
            expect(isRefused).toBe(true)
            expect(text).toContain(
              'Somebody drew steps for "glasshouse#301". Ask the person: if they choose "Stands still"',
            )
          }
          expect(sheetFile(folder, 'glasshouse')).toBe(before)
        },
        PATIENT,
      )

      await it(
        'lets the rest of a pond move where somebody drew steps for one tile of it',
        async () => {
          const { folder, bench, move } = await gameToMove()
          const place = { spriteSetId: 'garden', spriteId: 8 }
          await bench.game.change(async () => expect(stepsInGame(bench.store, place)?.begin()).toBe(true))
          const theirs = movesIn(folder, 'garden').get(8)
          const { text } = await move({ picture: 'garden:Pond', moves: 'flows', speed: 'slow' })
          expect(text).toContain('Of "garden:Pond" these stay as they are: 8. Somebody drew steps for them.')
          expect(text).toContain('garden:Pond flows slowly, 49 pictures')
          expect(movesIn(folder, 'garden').get(8)).toStrictEqual(theirs)
        },
        PATIENT,
      )

      await it(
        'shows the steps before anything is changed, in words alone and in a picture',
        async () => {
          const change = { picture: 'garden:Sunflower', moves: 'sways' }
          const shown = []
          for (const pictures of ['none', 'small', 'full'] as const) {
            const { folder, build } = await gameToMove(pictures)
            const before = sheetFile(folder, 'garden')
            const told = await build({ why: 'x', only_try: true, changes: [{ ...change, speed: 'slow' }] })
            expect(told.text).toContain('garden#180, one after the other: 0 for ')
            expect(told.text).toContain('1 differs in 23 pixels, row 22-27 column 9-14')
            expect(sheetFile(folder, 'garden')).toBe(before)
            shown.push(told.pictures?.length ?? 0)
          }
          expect(shown).toStrictEqual([0, 1, 1])
        },
        PATIENT,
      )

      await it(
        'says what a picture can do where it cannot do what was asked',
        async () => {
          const { folder, move } = await gameToMove()
          const before = sheetFile(folder, 'garden')
          const saidTo = async (change: object) => {
            const { text, isRefused } = await move(change)
            return isRefused ? text : `not refused: ${text}`
          }
          expect(await saidTo({ picture: 'garden:Sunflower', moves: 'flickers' })).toContain(
            'nothing in "garden:Sunflower" flickers. What it can do: sways',
          )
          expect(await saidTo({ picture: 'garden#188', speed: 'slow' })).toContain('say with "moves" which')
          expect(await saidTo({ picture: 'garden:Sunflowr', moves: 'sways' })).toContain('Sunflower')
          expect(await saidTo({ picture: 'garden:Pond' })).toContain('moves')
          expect(await saidTo({ picture: ['garden:Pond', 'garden#8'], moves: 'flows', speed: 'fast' })).toContain(
            'twice',
          )
          expect(sheetFile(folder, 'garden')).toBe(before)
        },
        PATIENT,
      )

      await it(
        'offers lava on a ground somebody drew, and says of every ground what its cards say',
        async () => {
          const { bench, move } = await gameToMove()
          const shapes = [
            { colour: 'orange 2', fill: 'box row 0-15 column 0-15' },
            { colour: 'yellow 4', fill: 'box row 4 column 3-6' },
          ]
          await callTool(bench, 'draw', { paper: 'hot', views: { inside: { shapes } } })
          await callTool(bench, 'make_set', { kind: 'ground', paper: 'hot', name: 'lava', edge: 'stones' })
          const kept = await callTool(bench, 'keep_picture', { paper: 'lava', name: 'Lava' })
          expect(kept.text).toContain('own-grounds:Lava')
          await callTool(bench, 'look_at_pictures', { sheet: 'own-grounds' })
          const { store } = bench
          const grounds = [...(store.resource?.spriteSets ?? [])].flatMap(([spriteSetId, { data }]) =>
            (data?.terrains ?? []).flatMap(({ name, tiles }) =>
              tiles['255'] === undefined ? [] : [{ name, spriteSetId, spriteId: tiles['255'] }],
            ),
          )
          const flowing: string[] = []
          for (const { name, ...place } of grounds) {
            const picture = store.pictures.read(place)
            const ground = movesInGame(store, place)?.ground
            const ways = picture ? waysOf(picture, ground?.isOwn).map(({ way }) => way) : []
            const at = `${place.spriteSetId}#${place.spriteId}`
            const { text } = await callTool(bench, 'look_at_pictures', { pictures: [at] })
            expect(text).toContain(`What it can do: ${ways.join(', ') || 'nothing'}.`)
            if (ways.includes('flows')) flowing.push(`${place.spriteSetId}:${name}`)
          }
          expect(grounds.length > 10).toBe(true)
          // Before lava: the first two. Path, gravel and the red carpet have its colours, and are not among them.
          expect(flowing).toStrictEqual(['garden:Pond', 'forest:Fast stream', 'own-grounds:Lava'])
          const lava = await move({ picture: 'own-grounds:Lava', moves: 'flows' })
          expect(lava.text).toContain('Lava flows, 47 pictures.')
          const carpet = await move({ picture: 'hall:Red carpet', moves: 'flows' })
          expect(carpet.text).toContain('nothing in "hall:Red carpet" flows.')
        },
        PATIENT,
      )

      await it(
        'tells who looks at a picture how it moves and what else it can do',
        async () => {
          const { bench } = await gameToMove('small')
          const { text } = await callTool(bench, 'look_at_pictures', { pictures: ['garden#180', 'glasshouse#301'] })
          expect(text).toContain('garden#180 sways. What it can do: sways, glitters, bobs.')
          expect(text).toContain('moves in steps somebody drew. What it can do: ')
          expect(text).toContain('In the picture are the steps of garden#180, then of ')
          const beside = ['people-child/standing', 'garden#8', 'forest#220']
          const few = await callTool(bench, 'look_at_pictures', { pictures: beside })
          expect(few.text).toContain('forest#220, one after the other: ')
          expect(few.text).not.toContain('people-child/down stands still')
          const sheet = await callTool(bench, 'look_at_pictures', { sheet: 'garden' })
          expect(sheet.text).toContain('What moves by itself: ')
          expect(sheet.text).toContain('sways ')
        },
        PATIENT,
      )
    })
  })
}
