import { describe, expect, it } from '@gjsify/unit'
import { type ObjectPlacement, PlaceObjectCommand } from '@pixelrpg/engine'
import { NewThingInHand } from './new-thing-in-hand.ts'

const put = (defId: string, id = `${defId}-1`) =>
  new PlaceObjectCommand({ placement: { id, defId, layerId: 'l', tileX: 1, tileY: 1 } as ObjectPlacement })

const setup = () => {
  const did: string[] = []
  const at = { map: 'town' as string | null, now: 0, isThere: true }
  let known = () => {}
  const hand = new NewThingInHand({
    openMap: () => at.map,
    thingsKnown: () => new Promise((resolve) => (known = resolve)),
    isThere: () => at.isThere,
    arm: (id) => {
      did.push(`arm ${id}`)
      hand.handChanged(id)
    },
    sayPutItThere: () => did.push('tap the map'),
    choose: (id) => did.push(`choose ${id}`),
    sayAgain: (words) => did.push(`again ${words}`),
    now: () => at.now,
  })
  const listed = async () => {
    known()
    await Promise.resolve()
    await Promise.resolve()
  }
  return { did, at, hand, listed }
}

export default async () => {
  await describe('NewThingInHand', async () => {
    await it('goes into the hand once the page knows it, and is chosen when it stands', async () => {
      const { did, hand, listed } = setup()
      expect(hand.made('sign')).toBe(true)
      expect(did).toStrictEqual([])
      await listed()
      expect(did).toStrictEqual(['arm sign', 'tap the map'])
      hand.commandDone(put('sign'))
      // The second one is one of several.
      hand.commandDone(put('sign', 'sign-2'))
      expect(did.slice(2)).toStrictEqual(['choose sign-1'])
    })

    await it('is not for a thing that was made where no map is open', async () => {
      const { did, at, hand, listed } = setup()
      at.map = null
      expect(hand.made('sign')).toBe(false)
      await listed()
      expect(did).toStrictEqual([])
    })

    await it('stays out of the hand when somebody left the map, or took it back, meanwhile', async () => {
      const away = setup()
      away.hand.made('sign')
      away.at.map = 'cave'
      await away.listed()
      const undone = setup()
      undone.hand.made('sign')
      undone.at.isThere = false
      await undone.listed()
      expect([away.did, undone.did]).toStrictEqual([[], []])
    })

    await it('lets go of it for another thing, and hears only what was put down here', async () => {
      const { did, hand, listed } = setup()
      hand.made('sign')
      await listed()
      hand.commandDone(put('sign'), 'a friend')
      hand.commandDone(put('tree'))
      hand.handChanged('tree')
      hand.commandDone(put('sign'))
      expect(did).toStrictEqual(['arm sign', 'tap the map'])
    })

    await it('says what making it changed together with what to do, and again when nobody could read it', async () => {
      const { did, at, hand, listed } = setup()
      hand.made('enemy')
      expect(hand.isComing).toBe(true)
      hand.reported('Fighting is on.')
      await listed()
      expect([did, hand.isComing]).toStrictEqual([['arm enemy'], false])
      at.now = 1000
      hand.commandDone(put('enemy'))
      expect(did.slice(1)).toStrictEqual(['choose enemy-1', 'again Fighting is on.'])

      hand.made('enemy')
      hand.reported('Fighting is on.')
      await listed()
      at.now = 9000
      hand.commandDone(put('enemy'))
      expect(did.slice(3)).toStrictEqual(['arm enemy', 'choose enemy-1'])
    })
  })
}
