import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { NewThings, type NewThingsHost } from './new-things.ts'
import type { UndoOffer } from './undo-toasts.ts'

const OFFER: UndoOffer = { undo: () => {}, left: () => 1 }

/** The map `open` is on the screen, or a page without one. */
function setUp({ open = null as string | null } = {}) {
  const log: string[] = []
  const say = (kind: string) => (words: string) => void log.push(`${kind}: ${words}`)
  const placed: { defId: string }[] = []
  const state = { undo: () => {} }
  const things = new NewThings({
    window: null,
    store: {
      findEntity: (id: string) => ({ id, components: [] }),
      mapDatas: () => [{ objectPlacements: placed } as unknown as MapData],
    },
    toasts: {
      addToast: (toast: { title: string }) => log.push(`key: ${toast.title}`),
      askForMap: (show: () => unknown) => show(),
      showNotice: say('notice'),
      showToast: say('toast'),
      showUndoToast: (words: string) => {
        log.push(`undo: ${words}`)
        return { dismiss: () => log.push('put away'), set_custom_title: () => {} }
      },
      showWrappingUndoToast: (words: string, offer: UndoOffer) => {
        log.push(`long: ${words}`)
        state.undo = offer.undo
      },
    },
    openMap: () => open,
    mapView: () => ({ refreshThings: async () => {} }),
    arm: (id: string) => log.push(`arm ${id}`),
    sayTapTheMap: () => log.push('tap the map'),
    choose: () => {},
    showPage: (id: string) => log.push(`page of ${id}`),
    placeOnMap: () => {},
  } as unknown as NewThingsHost)
  return { things, log, placed, undo: () => state.undo() }
}

export default async () => {
  await describe('a thing somebody made', async () => {
    await it('opens its page away from a map, and what it changed is said in full', async () => {
      const { things, log } = setUp()
      things.showNewThing('hen')
      things.reportPictureBrought('$& Animals', OFFER)
      expect(log).toStrictEqual(['page of hen', 'long: Its picture came along: $& Animals'])
    })

    await it('goes into the hand beside a map, with a word about where to put it', async () => {
      const { things, log } = setUp({ open: 'village' })
      things.showNewThing('chest')
      await until(() => log.length === 2)
      expect(log).toStrictEqual(['arm chest', 'tap the map'])
    })

    await it('names what an Undo of the fighting took back', async () => {
      const { things, log, undo } = setUp()
      things.reportFighting({ turnedOn: true, hero: 'none' }, 'New enemy', OFFER)
      undo()
      expect(log).toStrictEqual(['long: Fighting is on. Now choose a hero.', 'toast: Undid: New enemy'])
    })

    await it('asks for the key once the gate stands', async () => {
      const { things, log, placed } = setUp()
      things.reportGateMade('gate', { name: 'Ticket', isNew: false, isSwitch: false, thingId: 'key' }, OFFER)
      things.gateKey.thingsChanged()
      expect(log).toStrictEqual(['undo: Made a gate for “Ticket”'])
      placed.push({ defId: 'gate' })
      things.gateKey.thingsChanged()
      expect(log.slice(1)).toStrictEqual(['put away', 'key: Now hide “Ticket”'])
    })
  })
}
