/** Both pages of the Library, from what an editor hands over to the message. GJS only: the controllers draw pictures. */

import { describe, expect, it, on } from '@gjsify/unit'
import type { EntityDefinition } from '@pixelrpg/engine'

import type { CastView } from '../widgets/cast-view.ts'
import type { ObjectsView } from '../widgets/objects-view.ts'
import { CastController } from './cast-controller.ts'
import { noFiles } from './no-files.test-data.ts'
import { ObjectsController } from './objects-controller.ts'
import { offerEditBack } from './part-removal.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

const say = (id: string, text: string) => ({ id, type: 'show-text', text })
const mia = (lines: string[], ...actions: object[]) =>
  ({
    id: 'mia',
    name: 'Mia',
    components: [
      { type: 'dialogue', lines },
      { type: 'actions', actions },
    ],
  }) as unknown as EntityDefinition

/** Mia is open on a page of the Library; `edit` is what its editor does. */
function open(page: 'things' | 'characters', start: EntityDefinition) {
  const io = noFiles()
  const store = new ProjectStore(io)
  const said: { message: string; offer: UndoOffer; of: string }[] = []
  const host = {
    reportPartRemoved: (message: string, offer: UndoOffer, of: string) => said.push({ message, offer, of }),
  }
  const heard = new Map<string, (view: unknown, json: string) => void>()
  const view = new Proxy({ connect: (name: string, then: () => void) => void heard.set(name, then) } as object, {
    get: (own, name) => (own as Record<PropertyKey, unknown>)[name] ?? (() => undefined),
  })
  if (page === 'things') new ObjectsController(view as ObjectsView, store, { things: host } as never)
  else new CastController(view as CastView, store, { things: host } as never)
  const data = { id: 'game', name: 'Game', version: '1', maps: [], spriteSets: [], entityLibrary: [start] }
  const resource = { path: '/tmp/none/game-project.json', data, spriteSets: new Map(), maps: new Map() }
  store.setProject({ projectPath: resource.path, scenes: [], teleports: [], resource } as unknown as LoadedProject)
  return {
    store,
    said,
    mia: () => store.findEntity('mia'),
    edit: (next: EntityDefinition) =>
      heard.get(page === 'things' ? 'object-changed' : 'character-entity-changed')?.(view, JSON.stringify(next)),
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('what is removed on a page of the Library', async () => {
      for (const page of ['things', 'characters'] as const) {
        await it(`has a message that names it and brings it back, for ${page}`, async () => {
          const before = mia(['Hi', 'Bye'], say('a', 'Look at that'))
          const { edit, said, mia: now } = open(page, before)
          edit(mia(['Hi'], say('a', 'Look at that')))
          expect(said.map(({ message, of }) => [message, of])).toStrictEqual([['Removed “Bye”', 'mia']])
          said[0].offer.undo()
          expect(now()).toStrictEqual(before)
          edit(mia(['Hi', 'Bye']))
          expect(said[1].message).toBe('Removed “Look at that”')
          said[1].offer.undo()
          expect(now()).toStrictEqual(before)
          // Taking it back is no delete.
          expect(said.length).toBe(2)
        })
      }

      await it('names an ability, and not what it had brought along', async () => {
        const whole = mia(['Hi'])
        const { edit, said, mia: now } = open('things', whole)
        edit({ ...whole, components: whole.components.slice(1) })
        expect(said[0].message).toBe('Removed “Dialogue”')
        said[0].offer.undo()
        expect(now()).toStrictEqual(whole)
      })

      await it('leaves alone what was written since', async () => {
        const { edit, said, mia: now } = open('things', mia(['Hi', 'Bye'], say('a', 'One'), say('b', 'Two')))
        edit(mia(['Hi'], say('a', 'One'), say('b', 'Two')))
        const { offer } = said[0]
        const was = offer.left()
        edit({ ...mia(['Hello'], say('a', 'One'), say('b', 'Three')), name: 'Anna' })
        expect(offer.left()).toBe(was)
        offer.undo()
        const anna = { ...mia(['Hello', 'Bye'], say('a', 'One'), say('b', 'Three')), name: 'Anna' }
        expect(now()).toStrictEqual(anna)
        expect(offer.left()).toBe(!was)
      })

      await it('comes back one after the other', async () => {
        const start = mia(['One', 'Two', 'Three'])
        const { edit, said, mia: now } = open('characters', start)
        edit(mia(['One', 'Two']))
        edit(mia(['One']))
        expect(said.map(({ offer }) => offer.left())).toStrictEqual([true, true])
        said[1].offer.undo()
        expect(now()).toStrictEqual(mia(['One', 'Two']))
        expect(said[0].offer.left()).toBe(true)
        said[0].offer.undo()
        expect(now()).toStrictEqual(start)
      })

      await it('brings back all lines that went at once', async () => {
        const start = mia(['One', 'Two'])
        const { edit, said, mia: now } = open('things', start)
        edit(mia([]))
        expect(said[0].message).toBe('Removed')
        said[0].offer.undo()
        expect(now()).toStrictEqual(start)
      })

      await it('brings one talk back, whatever a friend did to the thing meanwhile', async () => {
        const { store, said, mia: now } = open('things', mia(['Hi'], say('a', 'One')))
        const talk = {
          words: 'Removed “Oh”',
          of: 'mia',
          canUndo: (thing: EntityDefinition | null) => thing !== null && thing.name !== 'Mia, and a talk',
          undo: (thing: EntityDefinition) => ({ ...thing, name: `${thing.name}, and a talk` }),
        }
        const host = {
          reportPartRemoved: (message: string, offer: UndoOffer, of: string) => said.push({ message, offer, of }),
        }
        offerEditBack(store, host, 'objects', talk, () => {})
        const [{ message, offer, of }] = said
        expect([message, of, offer.left()]).toStrictEqual(['Removed “Oh”', 'mia', true])
        store.upsertEntity(mia(['Hello'], say('a', 'Two')), 'remote')
        expect(offer.left()).toBe(true)
        offer.undo()
        expect(now()).toStrictEqual({ ...mia(['Hello'], say('a', 'Two')), name: 'Mia, and a talk' })
        expect(offer.left()).toBe(false)
        store.removeEntity('mia', 'remote')
        expect(offer.left()).toBe(false)
        offer.undo()
        expect(now()).toBe(null)
      })

      for (const page of ['things', 'characters'] as const) {
        await it(`brings back the one thing that was picked, for ${page}`, async () => {
          const gives = (itemId: string, qty = 1) => mia(['Hi'], { id: 'g', type: 'give-item', itemId, qty })
          const { store, edit, said, mia: now } = open(page, gives('key'))
          store.upsertItem({ id: 'key', name: 'Old key', kind: 'key' } as never)
          edit(gives(''))
          expect(said.map(({ message, of }) => [message, of])).toStrictEqual([['Removed “Old key”', 'mia']])
          const { offer } = said[0]
          edit(gives('', 3))
          expect(offer.left()).toBe(true)
          offer.undo()
          expect(now()).toStrictEqual(gives('key', 3))
          expect(offer.left()).toBe(false)
          expect(said.length).toBe(1)
        })
      }

      await it('has nothing to bring back once something else was picked, or its action is gone', async () => {
        const rings = (sound: string) => mia(['Hi'], { id: 's', type: 'play-sfx', sound })
        const { edit, said } = open('things', rings('bell'))
        edit(rings(''))
        expect(said[0].message).toBe('Removed')
        edit(rings('dog'))
        expect(said[0].offer.left()).toBe(false)
        edit(rings(''))
        edit(mia(['Hi']))
        expect(said[1].offer.left()).toBe(false)
      })

      for (const page of ['things', 'characters'] as const) {
        await it(`says that a state has another picture and takes it back, for ${page}`, async () => {
          const picture = (spriteId: number) => ({ type: 'visual', spriteSetId: 'garden', spriteId })
          const chest = (...look: object[]) => {
            const steps = { type: 'actions', actions: [say('b', 'Empty')] }
            const open = { id: 'open', when: { flag: 'opened', equals: true }, components: [...look, steps] }
            return { ...mia(['Hi']), states: [{ id: 'far', components: [] }, open] } as unknown as EntityDefinition
          }
          const { edit, said, mia: now } = open(page, chest(picture(1)))
          edit(chest(picture(2)))
          edit(chest())
          expect(said.map(({ message }) => message)).toStrictEqual(['Picture changed', 'Looks as usual again'])
          expect(said.map(({ offer }) => offer.left())).toStrictEqual([false, true])
          said[1].offer.undo()
          expect(said.map(({ offer }) => offer.left())).toStrictEqual([true, false])
          said[0].offer.undo()
          expect(now()).toStrictEqual(chest(picture(1)))
          expect(said.length).toBe(2)
        })
      }

      await it('is not offered for somebody who is gone', async () => {
        const { store, edit, said } = open('things', mia(['Hi', 'Bye']))
        edit(mia(['Hi']))
        store.removeEntity('mia', 'objects')
        expect(said[0].offer.left()).toBe(false)
      })
    })
  })
}
