/** Whoever talks to a hero who hides them is drawn over the hero, and nothing else moves in the order. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, Graphic, Scene } from 'excalibur'

import {
  ActionRunComponent,
  DialogueStateComponent,
  MovementComponent,
  PlacementIdComponent,
  PlayerComponent,
} from '../components/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { TalkFrontSystem } from './talk-front.system.ts'

/** A picture nobody draws: Node has no canvas. */
class Blank extends Graphic {
  clone(): Graphic {
    return new Blank({ width: this.width, height: this.height })
  }
  protected _drawImage(): void {}
}

const LIBRARY = [
  { id: 'olaf', name: 'Olaf', components: [], editorData: { template: 'npc' } },
  { id: 'other', name: 'Counter', components: [], editorData: { template: 'shop' } },
]
const BOX = () => new DialogueStateComponent([['Hello']], 'Olaf')

/** `foot`: where the feet are, in px. The hero stands in front of who has their feet further up. */
function figure(name: string, foot: number, height: number, z: number): Actor {
  const actor = new Actor({ name, x: 40, y: foot - 8, width: 16, height: 16, z })
  actor.graphics.use(new Blank({ width: 16, height }))
  actor.graphics.offset.y = 8 - height / 2
  return actor
}

function rig({ foot = 100, height = 16, heroFoot = 116, heroHeight = 32 } = {}) {
  const scene = new Scene()
  const system = new TalkFrontSystem(LIBRARY)
  system.onInitialize(scene.world, scene)
  const hero = figure('hero', heroFoot, heroHeight, 5)
  hero.addComponent(new PlayerComponent())
  const olaf = figure('olaf', foot, height, 4)
  olaf.addComponent(new PlacementIdComponent('p1', 'olaf'))
  const other = figure('other', foot, height, 4)
  other.addComponent(new PlacementIdComponent('p2', 'other'))
  for (const actor of [hero, olaf, other]) scene.add(actor)
  const ticks = (times: number) => {
    for (let i = 0; i < times; i++) {
      system.onUpdate()
      scene.world.entityManager.processEntityRemovals()
    }
  }
  const open = () => SessionState.set(scene, BOX())
  const close = () => SessionState.unset(scene, DialogueStateComponent)
  return { hero, olaf, other, ticks, open, close }
}

export default async () => {
  await describe('TalkFrontSystem', async () => {
    await it('draws the one who speaks over the hero, for as long as the box is open', async () => {
      const { hero, olaf, other, ticks, open, close } = rig()
      const at = [olaf.pos.x, olaf.pos.y]
      ticks(3)
      expect(olaf.z).toBe(4)
      open()
      ticks(1)
      expect(olaf.z).toBeGreaterThan(hero.z)
      expect([other.z, hero.z, olaf.pos.x, olaf.pos.y]).toStrictEqual([4, 5, ...at])
      ticks(50)
      expect(olaf.z).toBeGreaterThan(hero.z)
      close()
      ticks(20)
      expect(olaf.z).toBe(4)
    })

    await it('does not fall back between two texts of a talk', async () => {
      const { hero, olaf, ticks, open, close } = rig()
      const order: boolean[] = []
      for (let text = 0; text < 3; text++) {
        open()
        for (let i = 0; i < 4; i++) {
          ticks(1)
          order.push(olaf.z > hero.z)
        }
        close()
        for (let i = 0; i < 3; i++) {
          ticks(1)
          order.push(olaf.z > hero.z)
        }
      }
      expect(order.every(Boolean)).toBe(true)
    })

    await it('lifts only people: a chest or a counter stays under the hero, whatever it says', async () => {
      const { hero, olaf, other, ticks, open } = rig()
      olaf.removeComponent(PlacementIdComponent, true)
      other.addComponent(new ActionRunComponent([], true, 'action-button', 'local'))
      open()
      ticks(1)
      expect([other.z, olaf.z]).toStrictEqual([4, 4])
      // Whoever walks is somebody, from whatever template they were made.
      other.addComponent(new MovementComponent(3))
      ticks(1)
      expect(other.z).toBeGreaterThan(hero.z)
    })

    await it('leaves who can be seen as they are: beside, above or before the hero', async () => {
      const tall = rig({ height: 48 })
      const below = rig({ foot: 132 })
      const far = rig({ foot: 60 })
      for (const r of [tall, below, far]) {
        r.open()
        r.ticks(2)
        expect(r.olaf.z).toBe(4)
      }
    })

    await it('stands on nobody: a face over the head of the hero is seen as it is', async () => {
      // As far apart as a tap from below leaves them, and closer.
      for (const [heroFoot, isLifted] of [
        [115, false],
        [106, true],
      ] as const) {
        const { hero, olaf, ticks, open } = rig({ heroFoot, heroHeight: 22 })
        olaf.addComponent(new MovementComponent(3))
        open()
        ticks(1)
        expect([heroFoot, olaf.z > hero.z]).toStrictEqual([heroFoot, isLifted])
      }
    })

    await it('takes nobody for a mat, however close the hero stands', async () => {
      const { hero, olaf, ticks, open } = rig({ heroFoot: 103 })
      olaf.addComponent(new MovementComponent(3))
      open()
      ticks(1)
      expect(olaf.z).toBeGreaterThan(hero.z)
    })

    await it('gives back the place in the order that they have come to meanwhile', async () => {
      const { hero, olaf, ticks, open, close } = rig()
      open()
      ticks(2)
      // Somebody who walks is put in order anew.
      olaf.z = 4.5
      ticks(1)
      expect(olaf.z).toBeGreaterThan(hero.z)
      close()
      ticks(20)
      expect(olaf.z).toBe(4.5)
    })
  })
}
