/** Somebody is drawn while a friend plays: the friend sees them with their picture, and never an empty place. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, GraphicsGroup, Rectangle, Sprite, vec } from 'excalibur'
import { PlaceObjectCommand } from '../commands/object-placement.command.ts'
import { PlacementIdComponent, PlayerActorComponent } from '../components/index.ts'
import { MAX_PICTURE_LENGTH } from '../play-line/game-words.ts'
import type { GameProjectResource } from '../resource/GameProjectResource.ts'
import { applyEntityUpsert } from '../sync/project-operations.ts'
import type { EntityDefinition, SpriteSetData } from '../types/data/index.ts'
import { base64ToBytes } from '../utils/base64.ts'
import { friendBefore, speaks, thing } from './library-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST } from './two-devices-rig.ts'

const PNG = base64ToBytes(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
)
const COAT = {
  version: '1.0.0',
  id: 'coat',
  name: 'Coat',
  kind: 'character',
  image: { id: 'coat', path: 'coat.png', type: 'image' },
  spriteWidth: 1,
  spriteHeight: 1,
  columns: 1,
  rows: 1,
  sprites: [{ id: 0, col: 0, row: 0 }],
  characterAnimations: [{ id: 'idle-down', frames: [{ spriteId: 0, duration: 100 }] }],
} as unknown as SpriteSetData
/** Somebody who is somewhere else soon. */
const WALKS = [
  { type: 'movement', tilesPerSec: 4 },
  { type: 'npc-route', behavior: 'wander' },
]
const inCoat = [...speaks('Hi'), { type: 'visual', spriteSetId: 'coat', spriteId: 0 }]

/** What is drawn of somebody: a picture of a sheet, the block that stands for one, or nothing. */
function drawnOf(body: unknown): string {
  const graphic = (body as Actor | undefined)?.graphics.current
  const members = graphic instanceof GraphicsGroup ? graphic.members : []
  const [shown] = members.map((member) => ('graphic' in member ? member.graphic : member))
  if (shown instanceof Sprite) return 'picture'
  return shown instanceof Rectangle ? 'block' : 'nothing'
}

/** `picture` is the file whoever leads has of the new sheet. */
async function drawing(picture: Uint8Array | null) {
  const rig = await friendBefore(speaks('Hi'), {
    onOpened: ({ engine }, isLeader) => {
      if (isLeader) Object.assign((engine as unknown as { loader: object }).loader, { hostPicture: () => picture })
    },
  })
  return {
    ...rig,
    /** They draw somebody and add the sheet to the game, as the maker does. */
    async addSheet() {
      rig.data.spriteSets = [
        ...rig.data.spriteSets,
        { id: 'coat', path: 'spritesets/coat.json', type: 'spriteset', firstGid: 1 },
      ]
      void rig.engine.spriteSetsChanged('coat', () => COAT)
      await rig.pass(600)
    },
    friendSees: () => drawnOf(rig.bodies()[1]),
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('somebody drawn while a friend plays', async () => {
    await it('comes with their picture, and is there when the friend looks', async () => {
      const rig = await drawing(PNG)
      await rig.addSheet()
      await rig.edit((data) => void applyEntityUpsert(data, thing(inCoat)))
      expect([rig.friendSees(), rig.along.problem]).toStrictEqual(['picture', null])
    })

    await it('is a plain block until the picture comes, where the person was there before it', async () => {
      const rig = await drawing(PNG)
      await rig.edit((data) => void applyEntityUpsert(data, thing(inCoat)))
      expect(rig.friendSees()).toBe('block')
      await rig.addSheet()
      expect(rig.friendSees()).toBe('picture')
    })

    await it('is a plain block for the friend when the picture is larger than a run waits for', async () => {
      const large = new Uint8Array((MAX_PICTURE_LENGTH * 3) / 4 + 3)
      const rig = await drawing(large)
      await rig.addSheet()
      await rig.edit((data) => void applyEntityUpsert(data, thing(inCoat)))
      expect([rig.friendSees(), rig.along.problem]).toStrictEqual(['block', null])
    })

    await it('is there with their picture also when it takes long to read', async () => {
      const rig = await drawing(PNG)
      const resource = rig.guest.game.engine.gameProjectResource as GameProjectResource
      const takeSheet = resource.takeSheet.bind(resource)
      let read = () => {}
      const isRead = new Promise<void>((resolve) => {
        read = resolve
      })
      resource.takeSheet = async (...sheet) => {
        await isRead
        return takeSheet(...sheet)
      }
      await rig.addSheet()
      await rig.edit((data) => void applyEntityUpsert(data, { ...thing([...inCoat, ...WALKS]), id: 'bo' }))
      const placement = { id: 'bo', defId: 'bo', layerId: 'ground', tileX: 9, tileY: 9 }
      rig.engine.executeCommand(new PlaceObjectCommand({ placement }))
      await rig.pass(500)
      read()
      await rig.pass(4000)
      const [led, seen] = [rig.leader, rig.guest].map(({ game }) =>
        game.entities().find((one) => one.get(PlacementIdComponent)?.id === 'bo'),
      ) as Actor[]
      expect([drawnOf(seen), rig.along.problem]).toStrictEqual(['picture', null])
      // And walks where they do for whoever leads, give or take the way of the line.
      expect(led.pos.distance(vec(9.5 * 16, 9.5 * 16))).toBeGreaterThan(4)
      expect(led.pos.distance(seen.pos)).toBeLessThan(16)
    })

    await it('has their picture for a friend who comes after it', async () => {
      const rig = await drawing(PNG)
      rig.leave()
      await rig.pass(300)
      await rig.addSheet()
      await rig.edit((data) => void applyEntityUpsert(data, thing(inCoat)))
      const line = rig.newLine()
      rig.engine.together.lead(line.host, { name: 'Fox', place: 1 })
      const along = rig.guest.game.engine.together.playAlong(line.guest)
      await rig.pass(1500)
      expect([rig.friendSees(), along.problem]).toStrictEqual(['picture', null])
    })

    await it('can be who the friend plays, who wears the new picture as soon as it is there', async () => {
      const rig = await drawing(PNG)
      await rig.edit((data) => {
        const hero = data.entityLibrary?.find(({ id }) => id === data.playerActorId) as EntityDefinition
        const components = hero.components.map((one) =>
          one.type === 'visual' ? { ...one, spriteSetId: 'coat', spriteId: 0 } : one,
        )
        applyEntityUpsert(data, { ...hero, components })
      })
      await rig.addSheet()
      const hero = rig.hero(rig.guest, GUEST)?.get(PlayerActorComponent)
      const [frame] = hero?.animationsByRole['idle-down']?.frames ?? []
      expect([hero?.sheetId, frame?.graphic?.width]).toStrictEqual(['coat', 1])
    })
  })
}
