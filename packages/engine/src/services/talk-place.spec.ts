/** Whatever is said and asked, the hero and whoever they talk to stay in sight. */

import { describe, expect, it } from '@gjsify/unit'
import {
  Actor,
  type Engine,
  Entity,
  EventEmitter,
  GraphicsComponent,
  Rectangle,
  Scene,
  TransformComponent,
  vec,
} from 'excalibur'

import {
  ActionRunComponent,
  DialogueComponent,
  MovementComponent,
  PlacementIdComponent,
  PlayerComponent,
  TalkPlaceComponent,
} from '../components/index.ts'
import { AskSystem } from '../systems/ask.system.ts'
import { DialogueSystem } from '../systems/dialogue.system.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { askLayout } from './ask-layout.ts'
import { DEFAULT_TALK_PLACE, dialogueGeometry, hasRoomForAnswers, type TalkPlace } from './dialogue-layout.ts'
import { loadPixelFont, pixelAdvance } from './pixel-font.ts'
import { applyRuntimeMode } from './runtime-mode.ts'
import { skipLayout } from './skip-layout.ts'
import { boxRect, chooseTalkPlace } from './talk-place.ts'
import { TOUCH_MIN_TARGET } from './touch-layout.ts'
import { overlaps, type UiRect } from './ui-anchor.ts'

const DOM_AVAILABLE = typeof document !== 'undefined'
const LONG = 'Ja, ich helfe dir gerne bei der Suche nach dem verlorenen Schlüssel im Wald'
/** Each too long for one line of a column at the side. */
const SENTENCES = [
  'Ja, ich suche sie überall!',
  'Erst nach dem Mittagessen',
  'Wo hast du sie verloren?',
  'Frag bitte jemand anderen',
]
const QUESTIONS = { text: [], two: ['Ja', 'Nein'], four: [LONG, LONG, LONG, LONG] }

/** Surfaces in device pixels, and how many of those one game pixel has there. */
const SURFACES = [
  { width: 360, height: 640, zoom: 1 },
  { width: 1080, height: 1920, zoom: 4 },
  { width: 640, height: 360, zoom: 2 },
  { width: 1280, height: 720, zoom: 4 },
  { width: 1920, height: 1080, zoom: 6 },
  { width: 3440, height: 1440, zoom: 9 },
]

/** Hero and person in front of each other, or side by side, around a point: 16 wide and 24 high each. */
const pairs = (x: number, y: number, k: number): UiRect[][] => {
  const figure = (dx: number, dy: number) => ({ x: x + dx * k, y: y + dy * k, width: 16 * k, height: 24 * k })
  return [
    [figure(-8, -20), figure(-8, -4)],
    [figure(-16, -12), figure(0, -12)],
  ]
}

const covers = (surface: { width: number; height: number }, place: TalkPlace, labels: string[], figures: UiRect[]) => {
  const geometry = dialogueGeometry(surface, {}, place)
  const rows = labels.length > 0 ? askLayout(geometry, labels, pixelAdvance).rows : []
  return [boxRect(geometry), ...rows].some((rect) => figures.some((figure) => overlaps(rect, figure)))
}

const choose = (surface: { width: number; height: number }, labels: string[], figures: UiRect[]) =>
  chooseTalkPlace({
    geometryAt: (at) => {
      const geometry = dialogueGeometry(surface, {}, at)
      return hasRoomForAnswers(geometry) ? geometry : null
    },
    figures,
    labels,
    advance: pixelAdvance,
  })

export default async () => {
  await describe('talk place', async () => {
    for (const surface of SURFACES) {
      for (const [name, labels] of Object.entries(QUESTIONS)) {
        await it(`leaves both in sight wherever they stand: ${surface.width}x${surface.height}, ${name}`, async () => {
          const hidden: string[] = []
          for (let row = 1; row < 12; row++) {
            for (let column = 1; column < 12; column++) {
              const [x, y] = [(surface.width * column) / 12, (surface.height * row) / 12]
              for (const [i, figures] of pairs(x, y, surface.zoom).entries()) {
                const place = choose(surface, labels, figures)
                if (covers(surface, place, labels, figures)) hidden.push(`${column},${row},${i}`)
              }
            }
          }
          expect(hidden).toStrictEqual([])
        })
      }
    }

    await it('leaves both in sight in a small fixed picture, for a question of one line', async () => {
      const picture = { width: 1280, height: 720, k: 4 }
      const place = (at: TalkPlace) => ({ ...at, lines: 1 })
      const hidden: string[] = []
      for (let row = 1; row < 12; row++) {
        for (let column = 1; column < 12; column++) {
          for (const [i, figures] of pairs((1280 * column) / 12, (720 * row) / 12, 4).entries()) {
            const at = chooseTalkPlace({
              geometryAt: (at) => dialogueGeometry(picture, {}, place(at)),
              figures,
              labels: SENTENCES,
              advance: pixelAdvance,
            })
            const geometry = dialogueGeometry(picture, {}, place(at))
            const rects = [boxRect(geometry), ...askLayout(geometry, SENTENCES, pixelAdvance).rows]
            if (rects.some((rect) => figures.some((figure) => overlaps(rect, figure))))
              hidden.push(`${column},${row},${i}`)
          }
        }
      }
      expect(hidden).toStrictEqual([])
    })

    await it('has lower rows rather than cut answers', async () => {
      const surface = { width: 1280, height: 720, k: 4 }
      const figures = pairs(200, 640, 4)[1]
      const at = chooseTalkPlace({
        geometryAt: (at) => dialogueGeometry(surface, {}, { ...at, lines: 1 }),
        figures,
        labels: SENTENCES,
        advance: pixelAdvance,
      })
      expect(at).toMatchObject({ edge: 'top', answers: 'stack', low: true })
      const ask = askLayout(dialogueGeometry(surface, {}, { ...at, lines: 1 }), SENTENCES, pixelAdvance)
      expect(ask.cut).toBe(0)
    })

    for (const [ratio, k, low] of [
      [1, 2, 300],
      [2, 3, 320],
      [3, 5, 320],
    ]) {
      await it(`has answers a finger hits before lower ones, with large letters on a phone, ratio ${ratio}`, async () => {
        const surface = { width: 360 * ratio, height: 640 * ratio, k }
        const geometryAt = (at: TalkPlace) => {
          const geometry = dialogueGeometry(surface, {}, at, [], ratio)
          return hasRoomForAnswers(geometry) ? geometry : null
        }
        // At the bottom rows of the usual height would hide the one, at the top the other.
        const figures = [200, low].map((y) => ({ x: 150 * ratio, y: y * ratio, width: 32 * ratio, height: 48 * ratio }))
        const labels = ['Ausruhen', 'Nein danke']
        const place = chooseTalkPlace({ geometryAt, figures, labels, advance: pixelAdvance })
        const geometry = dialogueGeometry(surface, {}, place, [], ratio)
        const { rows } = askLayout(geometry, labels, pixelAdvance)
        expect(rows.every((row) => row.height >= TOUCH_MIN_TARGET * ratio)).toBe(true)
        expect([boxRect(geometry), ...rows].some((rect) => figures.some((figure) => overlaps(rect, figure)))).toBe(
          false,
        )
      })
    }

    await it('stays at its usual place where that covers nobody', async () => {
      for (const labels of Object.values(QUESTIONS)) {
        expect(choose({ width: 1280, height: 720 }, labels, [])).toMatchObject(DEFAULT_TALK_PLACE)
      }
      expect(choose({ width: 1280, height: 720 }, [], [])).toBe(DEFAULT_TALK_PLACE)
    })

    await it('has the question over its answers, and nothing leaves the screen', async () => {
      for (const surface of SURFACES) {
        for (const labels of [QUESTIONS.two, QUESTIONS.four]) {
          const geometry = dialogueGeometry(surface, {}, choose(surface, labels, []))
          const box = boxRect(geometry)
          for (const [chosen] of labels.entries()) {
            const { rows, fits, cut } = askLayout(geometry, labels, pixelAdvance, [], chosen)
            expect(fits).toBe(true)
            expect(cut).toBe(0)
            expect(rows.every((row) => row.y >= box.y + box.height && row.y + row.height <= surface.height)).toBe(true)
          }
          expect(box.y >= 0).toBe(true)
        }
      }
    })

    await it('leaves the pause button to be pressed, not covered by the question', async () => {
      const surface = { width: 640, height: 360 }
      const pause = { x: 590, y: 6, width: 44, height: 120 }
      const at = chooseTalkPlace({
        geometryAt: (place) => dialogueGeometry(surface, {}, place),
        figures: [],
        labels: QUESTIONS.four,
        advance: pixelAdvance,
        keepOff: [pause],
      })
      expect(overlaps(boxRect(dialogueGeometry(surface, {}, at)), pause)).toBe(false)
    })

    await it('keeps a box at the top, its answers and Skip on the screen', async () => {
      for (const surface of SURFACES) {
        const inset = { top: 40, bottom: 30 }
        const geometry = dialogueGeometry(surface, inset, { edge: 'top', answers: 'stack' })
        const skip = skipLayout(geometry, 'Skip', 1, pixelAdvance)
        const box = boxRect(geometry)
        expect(box.y >= 40).toBe(true)
        expect(skip.y >= box.y + box.height).toBe(true)
        expect(skip.y + skip.height <= surface.height - 30).toBe(true)
        const { rows, fits } = askLayout(geometry, QUESTIONS.four, pixelAdvance)
        expect(fits).toBe(true)
        expect(rows.every((row) => !overlaps(row, box))).toBe(true)
        expect(rows[3].y + rows[3].height <= surface.height - 30).toBe(true)
      }
    })

    if (!DOM_AVAILABLE) return

    /** A hero and a person in the world of a real scene; `camera` is what stands in the middle. */
    async function talk(heroY: number, camera = { x: 100, y: 100 }) {
      await loadPixelFont()
      const scene = new Scene()
      const resolution = { width: 1280, height: 720 }
      const ZOOM = 3
      scene.engine = {
        screen: {
          resolution,
          pixelRatio: 1,
          contentAreaOffset: { x: 0, y: 0 },
          worldToScreenCoordinates: ({ x, y }: { x: number; y: number }) =>
            vec((x - camera.x) * ZOOM + resolution.width / 2, (y - camera.y) * ZOOM + resolution.height / 2),
        },
      } as unknown as Engine
      const events = new EventEmitter<EngineEventMap>()
      const systems = [new DialogueSystem(events, () => true), new AskSystem(events)]
      for (const system of systems) {
        scene.world.add(system)
        system.onInitialize(scene.world, scene)
      }
      applyRuntimeMode(scene, true)
      const figure = (y: number) => {
        const transform = new TransformComponent()
        transform.pos = vec(100, y)
        const graphics = new GraphicsComponent()
        graphics.use(new Rectangle({ width: 16, height: 24 }))
        const entity = new Entity([transform, graphics])
        scene.world.add(entity)
        return entity
      }
      figure(heroY).addComponent(new PlayerComponent())
      figure(heroY - 16).addComponent(new ActionRunComponent([], true, 'action-button', 'hero'))
      return {
        scene,
        events,
        camera,
        tick: () => {
          for (const system of systems) system.onUpdate(16)
        },
        place: () => SessionState.get(scene, TalkPlaceComponent)?.place,
        ask: () =>
          events.emit(EngineEvent.ASK_REQUESTED, {
            prompt: 'Hilfst du mir?',
            options: QUESTIONS.four.map((label, i) => ({ id: `${i}`, label })),
          }),
      }
    }

    await it('moves the answers of a question aside, and only those of one that needs it', async () => {
      const { events, place, ask } = await talk(105)
      events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hallo!' })
      expect(place()).toStrictEqual(DEFAULT_TALK_PLACE)
      ask()
      // No higher than the one line of the question.
      expect(place()).toStrictEqual({ edge: 'bottom', answers: 'right', lines: 1 })
    })

    await it('looks again once the camera has come to rest, and then stays', async () => {
      const { events, camera, place, tick } = await talk(105, { x: 100, y: 20 })
      events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hallo!' })
      expect(place()?.edge).toBe('top')
      camera.y = 100
      tick()
      expect(place()?.edge).toBe('bottom')
      tick()
      camera.y = 20
      tick()
      expect(place()?.edge).toBe('bottom')
    })

    await it('shows whoever speaks, over a tall one before them, until the text is away', async () => {
      const { scene, events } = await talk(190)
      const stand = (id: string, y: number, height: number) => {
        const actor = new Actor({ pos: vec(40, y - height / 2), width: 16, height })
        actor.graphics.use(new Rectangle({ width: 16, height }))
        actor.addComponent(new PlacementIdComponent(id, id))
        actor.z = y
        scene.add(actor)
        return actor
      }
      const [granny, giant] = [stand('granny', 100, 32), stand('giant', 116, 48)]
      granny.addComponent(new MovementComponent(3))
      granny.addComponent(new DialogueComponent([], 'Granny'))
      events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hallo!', speaker: 'Granny' })
      expect(granny.z > giant.z).toBe(true)
      events.emit(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
      expect(granny.z).toBe(100)
    })

    await it('starts the next run at the usual place', async () => {
      const { scene, events, place } = await talk(190)
      events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hallo!' })
      expect(place()?.edge).toBe('top')
      applyRuntimeMode(scene, false)
      expect(place()).toBe(undefined)
    })
  })
}
