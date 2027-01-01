/** How a picture of a game moves, chosen on the drawing page: real files, and a friend. GJS only: the node target stubs `gi`. */

import { describe, expect, it, on } from '@gjsify/unit'
import type { ChangedPixel } from '@pixelrpg/drawing'
import { colourAt } from '@pixelrpg/drawing'
import type { PictureMovement } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { ChosenMovement } from '@pixelrpg/gjs'

import { following } from './draw-on-picture.ts'
import { movesInGame } from './moves-in-game.ts'
import type { PiecePlace } from './picture-edits.ts'
import { gameOnDisk, LAND, type Person, personOf } from './random-game.test-data.ts'
import { twoGames } from './two-games.test-data.ts'

const PLACE = { spriteSetId: LAND, spriteId: 9 }
const RED = '#d2504f'
const DOT: ChangedPixel = [3, 3, RED]
const SWAYS: ChosenMovement = { way: 'sways', speed: 'slow' }
const STILL: ChosenMovement = { way: 'still', speed: 'usual' }

const says = ({ store }: Person, ...ids: number[]) =>
  ids.map((id) => store.resource?.spriteSets.get(LAND)?.data?.sprites.find((sprite) => sprite.id === id)?.moves)

function movesOf({ store }: Person, place: Parameters<typeof movesInGame>[1] = PLACE) {
  const moves = movesInGame(store, place)
  if (!moves) throw new Error('this picture cannot move')
  return moves
}

async function alone() {
  const rig = await twoGames({ friends: 0 })
  rig.host.resource = await gameOnDisk()
  return { host: personOf(rig.host), close: () => rig.close() }
}

async function withFriend() {
  const rig = await twoGames({ friends: 1 })
  rig.host.resource = await gameOnDisk()
  const host = personOf(rig.host)
  rig.host.attach = (session) => host.store.setCollabSession(session)
  const [side] = rig.guests
  let friend: Person | null = null
  side.attach = (session) => {
    friend = personOf(side)
    friend.store.setCollabSession(session)
  }
  await rig.join(side)
  return { host, friend: friend as unknown as Person, close: () => rig.close() }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('how a picture of the game moves', async () => {
      await it('is one step in a row with the strokes, and Undo takes back one after the other', async () => {
        const { host, close } = await alone()
        const { pictures } = host.store
        const moves = movesOf(host)
        const seen = () => [colourAt(pictures.read(PLACE)!, 3, 3) === RED, moves.read().way]
        expect([moves.read(), pictures.canUndo(PLACE)]).toStrictEqual([STILL, false])
        moves.choose(SWAYS)
        expect([says(host, 9), moves.read()]).toStrictEqual([[{ way: 'sways', speed: 'slow' }], SWAYS])
        pictures.change(PLACE, { cells: [DOT] })
        moves.choose({ way: 'bobs', speed: 'usual' })
        expect(says(host, 9)).toStrictEqual([{ way: 'bobs' }])
        const back = [seen()]
        while (pictures.undo(PLACE)) back.push(seen())
        expect(back).toStrictEqual([
          [true, 'bobs'],
          [true, 'sways'],
          [false, 'sways'],
          [false, 'still'],
        ])
        while (pictures.redo(PLACE));
        expect([seen(), says(host, 9)]).toStrictEqual([[true, 'bobs'], [{ way: 'bobs' }]])
        await close()
      })

      await it('is no step where the same is chosen once more', async () => {
        const { host, close } = await alone()
        movesOf(host).choose(STILL)
        expect([says(host, 9), host.store.pictures.canUndo(PLACE)]).toStrictEqual([[undefined], false])
        await close()
      })

      await it('comes to a friend who has the picture open, and what they choose is not ours to take back', async () => {
        const { host, friend, close } = await withFriend()
        let told = 0
        const stop = following(friend.store, LAND)(() => told++)
        movesOf(host).choose(SWAYS)
        await until(() => movesOf(friend).read().way === 'sways')
        expect([told > 0, friend.store.pictures.canUndo(PLACE)]).toStrictEqual([true, false])
        stop()
        movesOf(friend).choose({ way: 'glitters', speed: 'usual' })
        await until(() => movesOf(host).read().way === 'glitters')
        expect([host.store.pictures.canUndo(PLACE), host.store.pictures.undo(PLACE)]).toStrictEqual([false, false])
        friend.store.pictures.undo(PLACE)
        await until(() => movesOf(host).read().way === 'sways')
        // As ours left it: now it can go back again.
        expect([host.store.pictures.undo(PLACE), movesOf(host).read()]).toStrictEqual([true, STILL])
        await close()
      })

      await it('goes back to the steps somebody drew, which are there as long as the page is', async () => {
        const { host, close } = await alone()
        const drawn: PictureMovement = {
          frames: [
            { spriteId: 1, duration: 300 },
            { spriteId: 2, duration: 100, mirrored: true },
          ],
        }
        host.store.sheets.setMovement(LAND, new Map([[9, drawn]]))
        const moves = movesOf(host)
        const own = moves.own()
        const [first, second] = [1, 2].map((spriteId) => host.store.pictures.read({ spriteSetId: LAND, spriteId })!)
        expect(own.map(({ ms }) => ms)).toStrictEqual([300, 100])
        const row = Array.from({ length: 16 }, (_, x) => x)
        expect(row.map((x) => colourAt(own[0].picture, x, 5))).toStrictEqual(row.map((x) => colourAt(first, x, 5)))
        expect(row.map((x) => colourAt(own[1].picture, x, 5))).toStrictEqual(
          row.map((x) => colourAt(second, 15 - x, 5)),
        )
        moves.choose({ way: 'flows', speed: 'usual' })
        expect([moves.read().way, moves.own().length]).toStrictEqual(['flows', 2])
        moves.choose({ way: 'own', speed: 'usual' })
        expect([moves.read().way, says(host, 9)]).toStrictEqual(['own', [drawn]])
        await close()
      })

      await it('is said by the first tile of a larger picture, and no single tile of it can move', async () => {
        const { host, close } = await alone()
        const columns = host.store.resource?.spriteSets.get(LAND)?.data?.columns ?? 0
        host.store.sheets.changePieces(LAND, () => [{ col: 1, row: 0, columns: 1, rows: 2 }])
        const piece: PiecePlace = { spriteSetId: LAND, spriteIds: [1, 1 + columns], columns: 1 }
        const drawn: PictureMovement = {
          frames: [
            { spriteId: 5, duration: 300 },
            { spriteId: 6, duration: 300 },
          ],
        }
        host.store.sheets.setMovement(LAND, new Map([[1 + columns, drawn]]))
        const moves = movesOf(host, piece)
        expect([moves.read().way, moves.own().map(({ picture: { height } }) => height)]).toStrictEqual([
          'own',
          [32, 32],
        ])
        moves.choose(SWAYS)
        expect(says(host, ...piece.spriteIds)).toStrictEqual([{ way: 'sways', speed: 'slow' }, undefined])
        host.store.pictures.undo(piece)
        expect(says(host, ...piece.spriteIds)).toStrictEqual([undefined, drawn])
        for (const spriteId of piece.spriteIds) {
          expect(movesInGame(host.store, { spriteSetId: LAND, spriteId })).toBe(undefined)
        }
        await close()
      })
    })
  })
}
