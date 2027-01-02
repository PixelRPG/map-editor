import { describe, expect, it } from '@gjsify/unit'
import { initialSaveRecord } from '../components/index.ts'
import { EngineEvent } from '../types/index.ts'
import { gameMarksIn, lacksIn } from './game-marks.ts'
import {
  bagWordIn,
  editWordIn,
  gameWordIn,
  packPlace,
  lookOnIn,
  packPlaces,
  type Place,
  placeIn,
  type Places,
  placesIn,
  readyIn,
  replyIn,
  sceneWordIn,
  skipWordIn,
  stepIn,
  type Whole,
  wholeIn,
} from './messages.ts'

/** Once over a line. */
const over = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

const hurt: Place = {
  key: 7,
  x: -12.5,
  y: 300.2,
  facing: 'left',
  walks: true,
  posed: false,
  onFoot: true,
  tileX: 3,
  tileY: 18,
  hearts: { hp: 0, maxHp: 4 },
  blinkMs: 120,
  restMs: 6400,
  carries: { key: 0, isInReach: false, canBeThrown: false },
}
const still: Place = {
  key: 0,
  x: 8,
  y: 8,
  facing: null,
  walks: false,
  posed: false,
  onFoot: false,
  tileX: 0,
  tileY: 0,
  hearts: null,
  blinkMs: 0,
  restMs: 0,
  carries: null,
}
const posed: Place = { ...still, key: 2, facing: 'down', posed: true, tileX: 5 }
const places: Places = { scene: 3, number: 9, atMs: 1234.5, jumps: 1, playedMs: 812, all: [hurt, still, posed] }
const whole = {
  scene: 3,
  atMs: 1234.5,
  record: initialSaveRecord([]),
  playing: 2,
  traces: [{ tileX: 3, tileY: 4, picture: { spriteSetId: 'floor', spriteId: 1 }, towards: 'left' }],
  cast: {
    away: [1],
    others: [
      { key: 20, is: { hero: 'player-2', number: 2, level: 3, name: 'Ida' } },
      { key: 21, is: { friend: { mapId: 'm', placementId: 'p', entityId: 'e' }, hasLeft: false } },
      { key: 22, is: { drop: { id: 'd', itemId: 'gem', tileX: 1, tileY: 2, layerId: 'ground' } } },
    ],
    fired: [2],
  },
  view: {
    focus: { tileX: null, tileY: null, easeMs: 200 },
    isLocked: true,
    isPaused: false,
    isTitle: false,
    skip: { number: 4, isWorth: true },
  },
  open: [[EngineEvent.SHOW_TEXT_REQUESTED, { text: { en: 'Hello', de: 'Hallo' } }]],
} satisfies Omit<Whole, 'places'>

/** What a scene takes. */
const NEEDS = { game: 'g', maps: { m: 'x', n: 'y' }, sheets: { floor: 'z' } }

/** One of everything a line may bring instead of what it should. */
const JUNK: readonly unknown[] = [
  null,
  undefined,
  0,
  -1,
  1.5,
  1e300,
  '',
  'x',
  true,
  [],
  [null],
  {},
  { a: {} },
  '__proto__',
]

/** Every value of `message` once replaced by every piece of junk. */
function* spoilt(message: Record<string, unknown>): Generator<Record<string, unknown>> {
  for (const key of Object.keys(message)) {
    for (const junk of JUNK) yield { ...message, [key]: junk }
    const value = message[key]
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const inner of spoilt(value as Record<string, unknown>)) yield { ...message, [key]: inner }
    }
    if (Array.isArray(value)) for (const junk of JUNK) yield { ...message, [key]: [...value, junk] }
  }
}

export default async () => {
  await describe('a message of a run that is led', async () => {
    await it('says the same after the line as before it', async () => {
      expect([hurt, still, posed].map((one) => placeIn(over(packPlace(one))))).toStrictEqual([hurt, still, posed])
      // One that only stands takes three numbers.
      expect(packPlace(still)).toStrictEqual([0, 80, 80])
      expect(placesIn(over(packPlaces(places)))).toStrictEqual(places)
      expect(wholeIn(over({ ...whole, places: packPlaces(places) }))).toStrictEqual({ ...whole, places })
      const { scene, atMs, traces, cast, view, open: said } = whole
      const step = { scene, atMs, playing: 3, traces, cast, view, said, places: packPlaces(places) }
      expect(stepIn(over(step))).toStrictEqual({ scene, atMs, playing: 3, traces, cast, view, said, places })
      expect(stepIn(over({ scene, atMs }))).toStrictEqual({ scene, atMs })
      expect(readyIn({ scene: 3 }, NEEDS)).toStrictEqual({ scene: 3 })
      const lacks = { game: true, maps: ['m'], sheets: ['floor'] }
      expect(readyIn(over({ scene: 3, lacks }), NEEDS)).toStrictEqual({ scene: 3, lacks })
      const reply = { scene: 3, number: 4 }
      expect(replyIn({ ...reply, playerId: 'local' })).toStrictEqual(reply)
      expect(replyIn({ ...reply, optionId: 'yes' })).toStrictEqual({ ...reply, optionId: 'yes' })
      const wish = { scene: 3, row: 'bag-apple' }
      expect(bagWordIn({ ...wish, playerId: 'local' })).toStrictEqual(wish)
      expect([{ scene: 3 }, { row: 'bag-apple' }, { ...wish, row: 7 }].map(bagWordIn)).toStrictEqual([null, null, null])
      expect(skipWordIn({ ...reply, playerId: 'local' })).toStrictEqual(reply)
      expect([{ scene: 3 }, { number: 4 }, { ...reply, number: -1 }].map(skipWordIn)).toStrictEqual([null, null, null])
      // An answer nobody can read is not the word for a text that was read.
      expect([7, '', null].map((optionId) => replyIn({ ...reply, optionId }))).toStrictEqual([null, null, null])
      expect(gameWordIn({ version: 1, game: 'a-b' })).toStrictEqual({ version: 1, game: 'a-b', plays: null })
      expect(gameWordIn({ version: 1, game: 'a-b', plays: 'player-2' })?.plays).toBe('player-2')
      expect([{ plays: true }, { plays: 1 }, {}, null].map((word) => lookOnIn(word).plays)).toStrictEqual([
        true,
        false,
        false,
        false,
      ])
      const word = { scene, atMs, map: 'm', needs: NEEDS, byDoor: true }
      expect(sceneWordIn(over(word))).toStrictEqual(word)
      expect(sceneWordIn(over({ ...word, map: null }))?.map).toBe(null)
    })

    await it('says where something lies on a map that begins left of zero', async () => {
      const { scene, atMs, traces, cast } = whole
      const at = { tileX: -3, tileY: -2 }
      const trace = { ...traces[0], ...at }
      const drop = { key: 1, is: { drop: { id: 'd', itemId: 'gem', ...at, layerId: 'ground' } } }
      const read = stepIn(over({ scene, atMs, traces: [trace], cast: { ...cast, others: [drop] } }))
      expect([read?.traces, read?.cast?.others]).toStrictEqual([[trace], [drop]])
    })

    await it('says who plays on another map, and leaves out whoever cannot be read', async () => {
      const ben = { playerId: 'player-2', number: 2, mapId: 'cave', name: 'Ben', hearts: { hp: 0, maxHp: 5 } }
      const mia = { playerId: 'local', number: 1, mapId: 'cave' }
      const read = (elsewhere: unknown) => {
        const { scene, atMs, cast } = whole
        return stepIn(over({ scene, atMs, cast: { ...cast, elsewhere } }))?.cast
      }
      expect(read([mia, ben])?.elsewhere).toStrictEqual([mia, ben])
      const broken = [{ ...ben, number: 9 }, { ...ben, mapId: 3 }, { ...ben, name: 7 }, null, 'x']
      expect(read([...broken.slice(0, 3), mia])?.elsewhere).toStrictEqual([mia])
      for (const one of [broken, 'x', 5, null, []]) expect(read(one)).toStrictEqual(whole.cast)
    })

    await it('says whose turn it is, or nothing of it', async () => {
      const turnOf = (turn: unknown) => {
        const read = wholeIn(over({ ...whole, places: packPlaces(places), view: { ...whole.view, turn } }))
        return read && read.view.turn
      }
      expect(turnOf('player-2')).toBe('player-2')
      expect([turnOf(undefined), turnOf(null), turnOf(''), turnOf(2)]).toStrictEqual(Array(4).fill(undefined))
    })

    await it('is read or refused and never throws, whatever is in it', async () => {
      const readers = [
        bagWordIn,
        editWordIn,
        gameWordIn,
        sceneWordIn,
        skipWordIn,
        (value: unknown) => readyIn(value, NEEDS),
        (value: unknown) => lacksIn(value, NEEDS),
        gameMarksIn,
        wholeIn,
        stepIn,
        placesIn,
        placeIn,
      ]
      for (const read of readers) for (const junk of JUNK) read(junk)
      let count = 0
      for (const message of spoilt({ ...whole, map: 'm', needs: NEEDS, places: packPlaces(places) })) {
        for (const read of readers) read(message)
        count++
      }
      expect(count).toBeGreaterThan(400)
    })

    await it('without what it needs is none', async () => {
      const { cast: _, ...castless } = { ...whole, places: packPlaces(places) }
      expect(wholeIn(castless)).toBe(null)
      for (const playing of [0, 5, 1.5, '2', null]) {
        const told = { ...whole, places: packPlaces(places), playing }
        expect([wholeIn(told), stepIn({ scene: 1, atMs: 5, playing })]).toStrictEqual([null, null])
      }
      expect(stepIn({ atMs: 5 })).toBe(null)
      expect(placesIn({ ...places, all: [[1, 2]] })).toBe(null)
      expect(placeIn([1, 2, Number.NaN])).toBe(null)
      expect(placeIn([-1, 2, 3])).toBe(null)
      expect(readyIn({ scene: -1 }, NEEDS)).toBe(null)
    })

    await it('keeps the events one can read when there is one among them one cannot', async () => {
      const said = [
        [EngineEvent.GAME_OVER, {}],
        ['of-a-newer-app', {}],
        [EngineEvent.PLAY_SFX_REQUESTED, { sound: 'a' }],
      ]
      expect(stepIn({ scene: 1, atMs: 2, said })?.said).toStrictEqual([said[0], said[2]])
    })
  })
}
