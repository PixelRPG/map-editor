import { describe, expect, it } from '@gjsify/unit'

import type { ChangedPixel, PixelChange } from './change.ts'
import type { Colour } from './colour.ts'
import { MOST_UNDO, PixelHistory } from './pixel-history.ts'

const [RED, BLUE, GREEN] = ['#d2504f', '#3a6fb0', '#4fa35a']
const SIDE = 3
const BOX = { left: 0, top: 0, width: SIDE, height: SIDE }

type Message =
  | { readonly edit: string; readonly turn: number; readonly change: PixelChange }
  | { readonly edit: string; readonly isOn: boolean }

/** One of several people at the same picture, with the picture as they see it. */
class Peer {
  history = new PixelHistory()
  picture = new Map<string, Colour | null>()
  own: string[] = []
  private made = 0

  constructor(readonly name: string) {
    this.picture.set('0,0', GREEN)
  }

  take(message: Message): Message {
    const under = (x: number, y: number) => this.picture.get(`${x},${y}`) ?? null
    const { cells } =
      'change' in message ? this.history.record(message, under) : this.history.switch(message.edit, message.isOn)
    for (const [x, y, colour] of cells) this.picture.set(`${x},${y}`, colour)
    return message
  }

  draw(...cells: ChangedPixel[]): Message {
    const edit = `${this.name}-${this.made++}`
    this.own.push(edit)
    return this.take({ edit, turn: this.history.nextTurn, change: { cells } })
  }

  switch(edit: string, isOn: boolean): Message {
    return this.take({ edit, isOn })
  }

  /** Somebody who joins gets the picture and what is known of it. */
  joinedBy(name: string): Peer {
    const peer = new Peer(name)
    peer.picture = new Map(this.picture)
    peer.history = PixelHistory.of(JSON.parse(JSON.stringify(this.history.copy())), BOX) ?? new PixelHistory()
    return peer
  }

  get seen(): string {
    return JSON.stringify([...this.picture].filter(([, colour]) => colour !== null).sort())
  }
}

/** The same numbers for the same seed. */
const random = (seed: number) => {
  let state = seed
  return (below: number) => {
    state = (state * 1103515245 + 12345) % 2147483648
    return Math.floor((state / 2147483648) * below)
  }
}

export default async () => {
  await describe('the history of a picture', async () => {
    await it('takes back only what one drew oneself', async () => {
      const ada = new Peer('ada')
      const mine = ada.draw([0, 0, RED], [1, 0, RED])
      ada.take({ edit: 'ben-0', turn: 1, change: { cells: [[1, 0, BLUE]] } })
      ada.switch(mine.edit, false)
      expect([ada.picture.get('0,0'), ada.picture.get('1,0')]).toStrictEqual([GREEN, BLUE])
      ada.switch('ben-0', false)
      expect(ada.picture.get('1,0')).toBeNull()
      ada.switch(mine.edit, true)
      expect([ada.picture.get('0,0'), ada.picture.get('1,0')]).toStrictEqual([RED, RED])
    })

    await it('gives two who take one pixel at once the same colour, and an undo shows the other one', async () => {
      const [ada, ben] = [new Peer('ada'), new Peer('ben')]
      const [red, blue] = [ada.draw([1, 1, RED]), ben.draw([1, 1, BLUE])]
      ada.take(blue)
      ben.take(red)
      expect([ada.picture.get('1,1'), ben.picture.get('1,1')]).toStrictEqual([BLUE, BLUE])
      ada.take(ben.switch(blue.edit, false))
      expect([ada.picture.get('1,1'), ben.picture.get('1,1')]).toStrictEqual([RED, RED])
    })

    await it('lets the later one win when the first was seen, whatever the names are', async () => {
      const [ada, ben] = [new Peer('ada'), new Peer('ben')]
      ada.take(ben.draw([1, 1, BLUE]))
      ben.take(ada.draw([1, 1, RED]))
      expect([ada.picture.get('1,1'), ben.picture.get('1,1')]).toStrictEqual([RED, RED])
    })

    await it('counts an edit once that comes twice', async () => {
      const ada = new Peer('ada')
      const red = ada.draw([1, 1, RED])
      ada.switch(red.edit, false)
      expect(ada.history.record(red as never, () => BLUE).cells).toStrictEqual([])
      expect(ada.picture.get('1,1')).toBeNull()
    })

    await it('forgets an edit that was not stored', async () => {
      const ada = new Peer('ada')
      ada.draw([1, 1, RED])
      const { edit } = ada.draw([1, 1, BLUE])
      ada.history.forget(edit)
      expect(ada.history.has(edit)).toBe(false)
      expect(ada.history.shown().cells).toStrictEqual([[1, 1, RED]])
    })

    await it('lets the oldest edits stay for good', async () => {
      const ada = new Peer('ada')
      for (let i = 0; i <= MOST_UNDO; i++) ada.draw([1, 1, i % 2 ? RED : BLUE])
      expect([ada.history.has('ada-0'), ada.history.has('ada-1')]).toStrictEqual([false, true])
      for (const edit of ada.own) ada.switch(edit, false)
      expect(ada.picture.get('1,1')).toBe(BLUE)
    })

    await it('refuses a copy that is none', async () => {
      const ada = new Peer('ada')
      ada.draw([1, 1, RED])
      const copy = ada.history.copy()!
      const wrong = [
        null,
        { ground: [] },
        { ...copy, ground: [] },
        { ...copy, ground: [{ edit: 'x-1', turn: 'late', pixels: [] }] },
        { ...copy, edits: [{ ...copy.edits[0], isOn: 1 }] },
        { ...copy, edits: [{ ...copy.edits[0], pixels: [['red', 0, 0, 0]] }] },
      ]
      expect(wrong.map((one) => PixelHistory.of(one, BOX))).toStrictEqual(wrong.map(() => null))
    })

    await it('ends the same for three who draw and undo as they like, and for one who joins', async () => {
      for (let seed = 1; seed <= 150; seed++) {
        const next = random(seed)
        const peers = [new Peer('ada'), new Peer('ben'), new Peer('cem')]
        // From each to each, in the order it was sent: that is all a line promises.
        const lines = peers.map(() => peers.map((): Message[] => []))
        const send = (from: number, message: Message) => {
          for (const line of lines[from]) line.push(message)
        }
        const deliver = (from: number, to: number) => {
          const message = lines[from][to].shift()
          if (message && from !== to) peers[to].take(message)
        }
        const steps = seed % 10 === 0 ? 2500 : 80
        const colours = [RED, BLUE, GREEN, null]
        for (let step = 0; step < steps; step++) {
          const at = next(3)
          const peer = peers[at]
          const deed = next(10)
          if (deed < 3) {
            const cells = Array.from(
              { length: 1 + next(4) },
              (): ChangedPixel => [next(SIDE), next(SIDE), colours[next(4)]],
            )
            send(at, peer.draw(...cells))
          } else if (deed < 5) {
            // Only what can still go back, as `OwnSteps` has it.
            const edit = peer.own.at(-1 - next(5))
            if (edit && peer.history.has(edit)) send(at, peer.switch(edit, next(2) === 0))
          } else deliver(next(3), at)
        }
        for (const [from, to] of peers.flatMap((_, a) => peers.map((_p, b) => [a, b]))) {
          while (lines[from][to].length > 0) deliver(from, to)
        }
        const late = peers[0].joinedBy('dan')
        const all = [...peers, late]
        expect(all.map(({ seen }) => seen)).toStrictEqual(all.map(() => peers[0].seen))
        // They know the same of it, too: an undo after that looks the same everywhere.
        for (const peer of peers) {
          const edit = peer.own.at(-1)
          if (edit) for (const one of all) one.switch(edit, false)
        }
        expect(all.map(({ seen }) => seen)).toStrictEqual(all.map(() => peers[0].seen))
        expect(all.every(({ picture, history }) => isAsShown(picture, history))).toBe(true)
      }
    })
  })
}

const isAsShown = (picture: ReadonlyMap<string, Colour | null>, history: PixelHistory): boolean =>
  history.shown().cells.every(([x, y, colour]) => (picture.get(`${x},${y}`) ?? null) === colour)
