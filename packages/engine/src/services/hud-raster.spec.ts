import { describe, expect, it } from '@gjsify/unit'
import { type HudPipRow, type HudSlotValue, hudValueKey } from '../components/hud-state.component.ts'
import type { HudSlotSpec } from '../game-systems/hud-slot-spec.ts'
import { context2d } from './canvas-2d.ts'
import { type HudPicture, pipRowsFit, rasterHudSlot } from './hud-raster.ts'
import { PLAYER_COLOURS } from './player-colours.ts'
import { MENU_WORDS } from './menu-words.ts'
import { loadPixelFont, pixelAdvance } from './pixel-font.ts'
import { PLAY_ALONG_WORDS } from './play-along-words.ts'
import { layoutText } from './text-layout.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { paintBaseSkin } from './skin-picture.ts'
import { BUILT_IN_SKIN_IDS, resolveUiSkin } from './ui-skin.ts'

const HEARTS: HudSlotSpec = { id: 'hearts', kind: 'pips', icon: 'heart', anchor: 'top-left', order: 0 }

/** How bright, 0 to 255, what is drawn is on its way in from each side in the middle rows: the first two pixels. */
function edges({ canvas }: HudPicture, k: number): { first: number; second: number }[] {
  const { width, height } = canvas
  const { data } = (context2d(canvas) as CanvasRenderingContext2D).getImageData(0, 0, width, height)
  const at = (x: number, y: number) => {
    const i = (Math.floor((y + 0.5) * k) * width + Math.floor((x + 0.5) * k)) * 4
    return data[i + 3] === 0 ? null : (data[i] + data[i + 1] + data[i + 2]) / 3
  }
  return [5, 6, 7].flatMap((y) =>
    [
      [0, 1],
      [width / k - 1, -1],
    ].map(([from, step]) => {
      let x = from
      while (at(x, y) === null) x += step
      return { first: at(x, y) as number, second: at(x + step, y) as number }
    }),
  )
}

export default async () => {
  const drawn = typeof document !== 'undefined' ? it : it.skip

  await describe('the hearts of the hero', async () => {
    await drawn('have a light line around their dark one, in every skin and at every scale', async () => {
      for (const base of BUILT_IN_SKIN_IDS) {
        const skin = resolveUiSkin({ base })
        for (const k of [1, 3]) {
          const picture = rasterHudSlot({ skin, picture: paintBaseSkin(skin) }, HEARTS, { filled: 1, total: 3 }, k, 200)
          expect(picture !== null).toBe(true)
          const seen = edges(picture as HudPicture, k)
          expect([base, k, seen.every(({ first, second }) => first > 200 && second < 60)]).toStrictEqual([
            base,
            k,
            true,
          ])
        }
      }
    })
  })
  await describe('the hearts of several', async () => {
    const skin = resolveUiSkin({ base: BUILT_IN_SKIN_IDS[0] })
    const sheet = () => ({ skin, picture: paintBaseSkin(skin) })
    const rows = (...hearts: (readonly [filled: number, total: number])[]) =>
      hearts.map(([filled, total], i) => ({ number: i + 1, filled, total }))
    const draw = (value: readonly HudPipRow[], room: number, k = 1) =>
      rasterHudSlot(sheet(), HEARTS, { rows: value }, k, room)
    /** Where the colour of a player begins, in UI pixels. */
    const plateOf = (picture: HudPicture, number: number, k = 1): number[] | null => {
      const { width, height } = picture.canvas
      const { data } = (context2d(picture.canvas) as CanvasRenderingContext2D).getImageData(0, 0, width, height)
      const wanted =
        PLAYER_COLOURS[number - 1]
          .slice(1)
          .match(/../g)
          ?.map((part) => Number.parseInt(part, 16)) ?? []
      for (let i = 0; i < data.length; i += 4) {
        if (wanted.every((part, at) => Math.abs(data[i + at] - part) <= 1) && data[i + 3] === 255) {
          return [(i / 4) % width, Math.floor(i / 4 / width)].map((at) => Math.floor(at / k))
        }
      }
      return null
    }

    await it('are all in full or all in short, and in full only in one line each', async () => {
      expect(pipRowsFit(rows([3, 3], [1, 3]), 66)).toBe(true)
      expect(pipRowsFit(rows([3, 3], [1, 3]), 65)).toBe(false)
      expect(pipRowsFit(rows([3, 3], [1, 4]), 66)).toBe(false)
      expect(pipRowsFit(rows([10, 10]), 400)).toBe(true)
      expect(pipRowsFit(rows([10, 11]), 400)).toBe(false)
    })

    await drawn('are a line each behind the plate of the player, at every scale', async () => {
      for (const k of [1, 2, 3]) {
        const picture = draw(rows([3, 3], [1, 3], [0, 2]), 200, k) as HudPicture
        expect([picture.width, picture.height]).toStrictEqual([66, 50])
        const plates = [1, 2, 3].map((number) => plateOf(picture, number, k))
        expect(plates.map((at) => at?.[1])).toStrictEqual([4, 20, 36])
        expect(new Set(plates.map((at) => at?.[0])).size).toBe(1)
        expect(plateOf(picture, 4, k)).toBe(null)
      }
    })

    await drawn('stand in twos in short, and under each other where it is narrow', async () => {
      await loadPixelFont()
      const many = rows([12, 12], [4, 8], [0, 6], [7, 10])
      const at = (room: number) => {
        const picture = draw(many, room) as HudPicture
        expect(picture.width <= room).toBe(true)
        return [1, 2, 3, 4].map((number) => plateOf(picture, number) as number[])
      }
      const lines = (places: number[][]) => new Set(places.map(([, y]) => y)).size
      expect([312, 170, 82].map((room) => lines(at(room)))).toStrictEqual([1, 2, 4])
      const [one, two, three] = at(170)
      expect([one[1] === two[1], one[0] === three[0]]).toStrictEqual([true, true])
    })

    await drawn('say who rests: a sign, and the hearts they come back with, which fill from below', async () => {
      const red = (filled: number, room = 200) => {
        const value = [...rows([3, 3]), { number: 2, filled, total: 4, rests: 2 }]
        const picture = draw(value, room) as HudPicture
        const { width, height } = picture.canvas
        const ctx = context2d(picture.canvas) as CanvasRenderingContext2D
        // Behind the plate and below the line of the first player.
        const { data } = ctx.getImageData(18, height / 2, width - 18, height / 2)
        let count = 0
        for (let i = 0; i < data.length; i += 4) if (data[i] > 180 && data[i + 1] < 100 && data[i + 3] > 200) count++
        return count
      }
      const [none, some, one, both] = [0, 0.5, 1, 2].map((filled) => red(filled))
      expect(none).toBe(0)
      expect([some > none, one > some, both]).toStrictEqual([true, true, one * 2])
      // The sign needs a place of its own where all their hearts are few.
      expect(pipRowsFit([{ number: 1, filled: 0, total: 1, rests: 1 }], 34)).toBe(false)
      expect(pipRowsFit(rows([1, 1]), 34)).toBe(true)
    })

    await drawn('tell in short who rests from who has none left', async () => {
      await loadPixelFont()
      const value = (row: Partial<HudPipRow>) => [{ number: 1, filled: 0, total: 12, ...row }]
      const white = (row: Partial<HudPipRow>) => {
        const { canvas } = draw(value(row), 82) as HudPicture
        const { data } = (context2d(canvas) as CanvasRenderingContext2D).getImageData(0, 0, canvas.width, canvas.height)
        return data.filter((_, i) => i % 4 === 0 && data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255)
          .length
      }
      const inShort = (row: Partial<HudPipRow>) => (draw(value(row), 82) as HudPicture).canvas.toDataURL()
      expect(white({ rests: 6 }) > white({})).toBe(true)
      expect(inShort({ rests: 6, filled: 2.75 })).toBe(inShort({ rests: 6, filled: 2 }))
      // And it is drawn anew once they are back, with as many hearts as before.
      const keys = [value({ filled: 6 }), value({ filled: 6, rests: 6 })].map((rows) => hudValueKey({ rows }))
      expect(new Set(keys).size).toBe(2)
    })

    await drawn('and the gold of one of them has their plate before the coin', async () => {
      await loadPixelFont()
      const purse: HudSlotSpec = { id: 'gold', kind: 'counter', icon: 'coin', anchor: 'top-right', order: 0 }
      const [alone, theirs] = [25, { count: 25, player: 2 }].map(
        (value) => rasterHudSlot(sheet(), purse, value, 1, 200) as HudPicture,
      )
      expect([theirs.width - alone.width, theirs.height - alone.height]).toStrictEqual([16, 0])
      expect(plateOf(alone, 2)).toBe(null)
      expect(plateOf(theirs, 2) !== null).toBe(true)
    })

    await drawn('and a hint has the plates of those it is for, each line beside its icon', async () => {
      await loadPixelFont()
      const prompt: HudSlotSpec = { id: 'prompt', kind: 'prompt', icon: 'action', anchor: 'bottom', order: 0 }
      const shown = (value: HudSlotValue, room = 200) => rasterHudSlot(sheet(), prompt, value, 1, room) as HudPicture
      const alone = shown('Read')
      const both = shown({ lines: [{ text: 'Read', players: [1, 2] }] })
      const each = shown({
        lines: [
          { text: 'F: Read', players: [1] },
          { text: 'Read', players: [2, 3] },
        ],
      })
      expect([both.width - alone.width, both.height - alone.height]).toStrictEqual([32, 0])
      expect(each.height - alone.height).toBe(18)
      const [one, two, three] = [1, 2, 3].map((number) => plateOf(each, number) as number[])
      expect([one[0] === three[0], two[0] < three[0], one[1] < two[1], two[1] === three[1]]).toStrictEqual([
        true,
        true,
        true,
        true,
      ])
      const line: HudSlotSpec = { id: 'line', kind: 'line', anchor: 'bottom', order: 0 }
      const [plain, theirs] = [{ text: 'Walk' }, { text: 'Walk', players: [2] }].map(
        (value) => rasterHudSlot(sheet(), line, value, 1, 200) as HudPicture,
      )
      expect([theirs.width - plain.width, plateOf(theirs, 2) !== null]).toStrictEqual([16, true])
    })

    await drawn('and a hint that is too long for the screen goes on below', async () => {
      await loadPixelFont()
      const hint: HudSlotSpec = { id: 'hint', kind: 'prompt', icon: 'attack', anchor: 'bottom', order: 0 }
      // An upright phone with large letters.
      for (const text of Object.values(MENU_WORDS.attackByPad)) {
        const short = rasterHudSlot(sheet(), hint, { lines: [{ text: 'X', players: [3] }] }, 1, 164) as HudPicture
        const long = rasterHudSlot(sheet(), hint, { lines: [{ text, players: [3] }] }, 1, 164) as HudPicture
        expect([long.width <= 164, long.height > short.height]).toStrictEqual([true, true])
      }
    })
  })

  await describe('the hints that come by themselves', async () => {
    await it('fit on an upright phone with large letters, in every language', async () => {
      const { walkByFinger, walkByKeys, walkByLeftKeys, walkByArrowKeys, walkByLettersOnly, walkByPad } = MENU_WORDS
      const { roomByKey, roomByPad, roomByFinger } = PLAY_ALONG_WORDS
      const walk = [walkByFinger, walkByKeys, walkByLeftKeys, walkByArrowKeys, walkByLettersOnly, walkByPad]
      const pages = (words: readonly LocalizedText[], maxWidth: number) =>
        words
          .flatMap((word) => Object.values(word))
          .map((text) => layoutText(text, { maxWidth, maxLines: 3, advance: pixelAdvance }).length)
      expect(new Set([...pages(walk, 140), ...pages([roomByKey, roomByPad, roomByFinger], 156)])).toStrictEqual(
        new Set([1]),
      )
    })
  })
}
