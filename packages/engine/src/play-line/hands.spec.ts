import { describe, expect, it } from '@gjsify/unit'
import { type Hands, handsIn, MOST_WAYS, STRENGTHS, TURNS, wayOf, wishOfWay } from './hands.ts'
import { dice } from './made-up-line.fixture.ts'

const NEVER = { count: 0, atMs: 0 }
const HANDS: Hands = {
  scene: 2,
  atMs: 900,
  ways: [
    { atMs: 100, turn: 0, strength: 0 },
    { atMs: 850, turn: 8, strength: 8 },
  ],
  action: { count: 3, atMs: 880 },
  attack: NEVER,
}

export default async () => {
  await describe('which way somebody holds, as it is told', async () => {
    await it('keeps the eight ways of the keys, and straight stays straight', async () => {
      const wrong: string[] = []
      for (const x of [-1, 0, 1])
        for (const y of [-1, 0, 1]) {
          const length = Math.hypot(x, y) || 1
          const { moveX, moveY } = wishOfWay(wayOf(x / length, y / length))
          const isSame = Math.abs(moveX - x / length) < 1e-9 && Math.abs(moveY - y / length) < 1e-9
          if (!isSame || (x === 0 && moveX !== 0) || (y === 0 && moveY !== 0)) wrong.push(`${x}, ${y}`)
        }
      expect(wrong).toStrictEqual([])
    })

    await it('never makes anybody faster than they can go', async () => {
      expect(wayOf(1, 1).strength).toBe(STRENGTHS)
      expect(wayOf(30, 0)).toStrictEqual({ turn: 0, strength: STRENGTHS })
    })

    await it('does not take the trembling of a stick for a new way', async () => {
      const roll = dice(5)
      const told = new Set<string>()
      for (let i = 0; i < 200; i++) {
        const angle = Math.PI / 8 + (roll() - 0.5) * 0.06
        const { turn, strength } = wayOf(Math.cos(angle) * 0.97, Math.sin(angle) * (0.96 + roll() * 0.02))
        told.add(`${turn} ${strength}`)
      }
      expect(told.size).toBe(1)
    })

    await it('stands for a wish that is none', async () => {
      expect(wayOf(Number.NaN, 0)).toStrictEqual({ turn: 0, strength: 0 })
      expect(wayOf(0.02, 0.02)).toStrictEqual({ turn: 0, strength: 0 })
    })
  })

  await describe('what came from somebody who plays along', async () => {
    await it('is read as it was sent', async () => {
      expect(handsIn(JSON.parse(JSON.stringify(HANDS)))).toStrictEqual(HANDS)
    })

    const wrong: Record<string, unknown> = {
      'nothing at all': null,
      'no list of ways': { ...HANDS, ways: undefined },
      'a time that is none': { ...HANDS, atMs: 'now' },
      'a way with a time that is none': { ...HANDS, ways: [{ atMs: null, turn: 0, strength: 1 }] },
      'a way that comes later than the message': { ...HANDS, ways: [{ atMs: 901, turn: 0, strength: 1 }] },
      'ways that are not in their order': { ...HANDS, ways: [...HANDS.ways].reverse() },
      'two ways at one time': { ...HANDS, ways: [HANDS.ways[0], HANDS.ways[0]] },
      'somebody who goes faster than anybody can': {
        ...HANDS,
        ways: [{ atMs: 1, turn: 0, strength: STRENGTHS + 1 }],
      },
      'a turn there is not': { ...HANDS, ways: [{ atMs: 1, turn: TURNS, strength: 1 }] },
      'part of a press': { ...HANDS, action: { count: 1.5, atMs: 1 } },
      'a press that is still to come': { ...HANDS, attack: { count: 1, atMs: 901 } },
      'too many ways': {
        ...HANDS,
        ways: Array.from({ length: MOST_WAYS + 1 }, (_, i) => ({ atMs: i, turn: 0, strength: 1 })),
      },
    }
    for (const [name, message] of Object.entries(wrong)) {
      await it(`is not taken with ${name}`, async () => {
        expect(handsIn(message)).toBe(null)
      })
    }
  })
}
