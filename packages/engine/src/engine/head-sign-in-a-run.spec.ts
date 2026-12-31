/**
 * A small picture over a head for a moment (`show-sign`), in a played project: over
 * whom, how long, where it goes, and that the marks of the players make way.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Graphic, Rectangle, type Scene, type Vector } from 'excalibur'
import { HeadSignComponent, HeroMarkComponent, PlacementIdComponent } from '../components/index.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { heroOf } from '../services/heroes.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { pauseRun, resumeRun } from '../services/run-pause.ts'
import { SIGN_SHOWN_MS } from '../systems/head-sign.system.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent } from '../types/index.ts'
import { until } from '../until.test-data.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { play, SECOND } from './seated-rig.ts'
import { playTwo } from './two-devices-rig.ts'
import { ME, type Tile } from './two-heroes-rig.ts'

const FRAME = 20
const SCREEN = { width: 768, height: 768 }
const ANN: Tile = [6, 6]

type Sign = Omit<Extract<ActionData, { type: 'show-sign' }>, 'id' | 'type'>
const sign = (more: Partial<Sign> = {}) =>
  ({ id: `${more.sign}-${more.target}`, type: 'show-sign', target: 'this', sign: 'heart', ...more }) as ActionData
const flag = (name: string): ActionData => ({ id: name, type: 'set-flag', flag: name, value: true })

/** As wide and high as it says, and all of it is seen. */
class Picture extends Graphic {
  constructor(
    width: number,
    private readonly tall: number,
  ) {
    super({ width, height: tall })
  }
  clone(): Picture {
    return new Picture(this.width, this.tall)
  }
  protected _drawImage(): void {}
}

const seenAs = ({ graphics }: Actor) => graphics.use(new Rectangle({ width: 16, height: 24 }))

function fillPicture({ engine }: Scene) {
  Object.assign(engine.screen, { worldToScreenCoordinates: (at: Vector) => at.scale(engine.currentScene.camera.zoom) })
}

/** Ann, whose list runs when somebody presses the button before her, in a room one sees all of. */
async function meet(actions: ActionData[] = [], { others = [] as string[], ann = ANN } = {}) {
  await loadPixelFont()
  const sheet = {
    data: { id: 'signs', sprites: [] },
    sprites: { 0: new Picture(16, 16), 1: new Picture(64, 64) },
    animations: {},
  } as unknown as SpriteSetResource
  const game = await play(others, {
    screen: SCREEN,
    sheets: { signs: sheet },
    things: [
      {
        id: 'ann',
        at: ann,
        components: [
          { type: 'trigger', on: 'action-button' },
          { type: 'actions', actions },
        ],
      },
    ],
  })
  const body = () =>
    game.scene().world.entities.find((one) => one.get(PlacementIdComponent)?.id === 'ann') as Actor | undefined
  fillPicture(game.scene())
  const people = () => [...(game.heroes() as Actor[]), body()].filter((one) => one !== undefined)
  for (const one of people()) seenAs(one)
  const over = (one: Actor | undefined) => one?.get(HeadSignComponent)?.element ?? null
  return {
    ...game,
    ann: body,
    me: () => game.heroOf(ME),
    over,
    wait: (ms: number) => game.frame(Math.ceil(ms / FRAME), FRAME),
    begin: () => {
      const { mapEvents } = game.engine
      const entity = body()
      if (entity) mapEvents?.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, on: 'action-button', playerId: ME })
      game.frame(2, FRAME)
    },
    ask: (event: Partial<Parameters<typeof show>[1]> = {}) => {
      show(game.scene(), event)
      game.frame(1, FRAME)
    },
    /** How many signs are on the screen. */
    signs: () => game.scene().world.entities.filter(({ name, isActive }) => name === 'head-sign' && isActive).length,
  }
}

function show(scene: Scene, event: { who?: object; sign?: string; picture?: object } = {}) {
  const { mapEvents } = scene as unknown as { mapEvents: { emit(type: string, event: object): void } }
  mapEvents.emit(EngineEvent.SIGN_REQUESTED, { who: { placementId: 'ann' }, sign: 'heart', ...event })
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a sign over a head', async () => {
    await it('is over whoever the step means, holds nobody up and goes by itself', async () => {
      const game = await meet([sign(), sign({ target: 'player', sign: 'note' }), flag('went-on')])
      const remembered: string[] = []
      game.engine.events.on(EngineEvent.FLAG_SET, ({ flag: name }) => void remembered.push(name))
      game.begin()
      expect(remembered).toStrictEqual(['went-on'])
      expect([game.over(game.ann())?.isActive, game.over(game.me())?.isActive]).toStrictEqual([true, true])
      game.wait(SIGN_SHOWN_MS / 2)
      const [above, ann] = [game.over(game.ann()), game.ann()]
      const { zoom } = game.scene().camera
      const bottom = (above?.pos.y ?? 0) + (above?.graphics.current?.height ?? 0)
      expect(bottom < (ann?.graphics.bounds.top ?? 0) * zoom).toBe(true)
      expect(bottom > ((ann?.graphics.bounds.top ?? 0) - 4) * zoom).toBe(true)
      game.wait(SIGN_SHOWN_MS / 2)
      expect([game.over(game.ann()), game.over(game.me()), game.signs()]).toStrictEqual([null, null, 0])
    })

    await it('can be a picture of the game, as large as on the map and never larger than two tiles', async () => {
      const game = await meet([sign({ sign: 'own', spriteSetId: 'signs', spriteId: 0 })])
      game.begin()
      const { zoom } = game.scene().camera
      const width = () => {
        const element = game.over(game.ann())
        return (element?.graphics.current?.width ?? 0) * (element?.scale.x ?? 0)
      }
      expect(width()).toBe(16 * zoom)
      game.ask({ sign: 'own', picture: { spriteSetId: 'signs', spriteId: 1 } })
      expect(width()).toBe(32 * zoom)
    })

    await it('does nothing without a picture or a person, or when a newer version wrote it, and the list goes on', async () => {
      const list = [
        sign({ sign: 'own' }),
        sign({ sign: 'own', spriteSetId: 'gone', spriteId: 3 }),
        sign({ target: 'placement', targetPlacementId: '' }),
        sign({ target: 'placement', targetPlacementId: 'gone' }),
        sign({ sign: 'fireworks' as never }),
      ]
      const game = await meet([...list, flag('went-on')])
      let went = false
      game.engine.events.on(EngineEvent.FLAG_SET, () => {
        went = true
      })
      game.begin()
      expect([went, game.signs()]).toStrictEqual([true, 0])
    })

    await it('takes the place of the one before over the same head', async () => {
      const game = await meet()
      game.ask()
      game.wait(SIGN_SHOWN_MS - 100)
      game.ask({ sign: 'question' })
      game.wait(SIGN_SHOWN_MS - 100)
      expect(game.signs()).toBe(1)
      game.wait(200)
      expect(game.signs()).toBe(0)
    })

    await it('is under the feet where the picture ends above', async () => {
      const game = await meet([], { ann: [6, 0] })
      game.ask()
      game.wait(300)
      const top = game.over(game.ann())?.pos.y ?? 0
      expect(top > (game.ann()?.graphics.bounds.bottom ?? 0) * game.scene().camera.zoom).toBe(true)
    })

    await it('goes with whoever goes, with a door and with the end of the run', async () => {
      const game = await meet()
      game.ask()
      const ann = game.ann()
      if (ann) game.scene().world.remove(ann, false)
      game.frame(2, FRAME)
      expect(game.signs()).toBe(0)

      game.ask({ who: { playerId: ME } })
      expect(game.signs()).toBe(1)
      const before = game.scene()
      const door = { targetMapId: 'cave', targetTileX: 6, targetTileY: 6, playerId: ME }
      game.engine.mapEvents?.emit(EngineEvent.TELEPORT_REQUESTED, door)
      await until(() => game.scene() !== before)
      game.frame(2, FRAME)
      expect(game.signs()).toBe(0)

      game.ask({ who: { playerId: ME } })
      game.engine.setRuntimeMode(false)
      game.frame(2, FRAME)
      expect(game.signs()).toBe(0)
    })

    await it('stays in a paused run and has its time after it', async () => {
      const game = await meet()
      game.ask()
      pauseRun(game.scene())
      game.wait(3 * SIGN_SHOWN_MS)
      expect(game.over(game.ann())?.graphics.isVisible).toBe(true)
      resumeRun(game.scene())
      game.wait(SIGN_SHOWN_MS + 100)
      expect(game.signs()).toBe(0)
    })

    await it('comes up a little, and simply stands there with less motion', async () => {
      const game = await meet()
      const places = () => {
        game.ask()
        const seen = () => [game.over(game.ann())?.pos.y, game.over(game.ann())?.graphics.opacity]
        const first = seen()
        game.wait(500)
        return [first, seen()]
      }
      const [first, then] = places()
      expect([Number(first[0]) > Number(then[0]), Number(first[1]) < 1, then[1]]).toStrictEqual([true, true, 1])
      game.engine.setReducedMotion(true)
      game.wait(SIGN_SHOWN_MS)
      const [still, later] = places()
      expect(still).toStrictEqual(later)
      expect(still[1]).toBe(1)
    })

    await it('has the place over the head, and the mark of a player waits below', async () => {
      const game = await meet([], { others: [SECOND] })
      game.put(SECOND, [9, 9])
      for (const hero of game.heroes()) seenAs(hero as Actor)
      game.wait(200)
      const mark = () => game.me().get(HeroMarkComponent)
      expect([mark()?.isBelow, mark()?.drop?.isActive]).toStrictEqual([false, true])
      game.ask({ who: { playerId: ME } })
      game.wait(300)
      const [drop, over] = [mark()?.drop, game.over(game.me())]
      const [dropTop, signTop] = [drop?.pos.y ?? 0, over?.pos.y ?? 0]
      const isApart =
        dropTop >= signTop + (over?.graphics.current?.height ?? 0) ||
        dropTop + (drop?.graphics.current?.height ?? 0) <= signTop
      expect([over?.graphics.isVisible, isApart]).toStrictEqual([true, true])
    })
  })

  await describe('a sign over a head, for whoever plays at another device', async () => {
    await it('is over the same head there, and gone there as well', async () => {
      const rig = await playTwo()
      const signOf = (at: 'leader' | 'guest') =>
        heroOf(rig[at].game.scene(), ME)?.get(HeadSignComponent)?.element?.isActive ?? false
      show(rig.leader.game.scene(), { who: { playerId: ME }, sign: 'bubble' })
      await rig.pass(400)
      expect([signOf('leader'), signOf('guest')]).toStrictEqual([true, true])
      await rig.pass(SIGN_SHOWN_MS + 400)
      expect([signOf('leader'), signOf('guest')]).toStrictEqual([false, false])
    })
  })
}
