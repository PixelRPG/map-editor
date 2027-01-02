import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

import type { ProjectSaveNotice, ProjectStoreNotice } from './project-store-events.ts'
import { noticeWords } from './store-notice-words.ts'
import { StoreNotices, type StoreNoticesHost } from './store-notices.ts'

type Button = { label: string; press: () => void }

/** A store that only says things, and toasts that only write down what they were given. */
function setUp({ paintsWith = '' } = {}) {
  const said: { how: string; text: string; button?: Button }[] = []
  const did: string[] = []
  const store = {
    unsaved: null as ProjectSaveNotice | null,
    saveAgain: () => void did.push('save'),
    say: (_notice: ProjectStoreNotice): void => {},
    on(_event: string, listener: (notice: ProjectStoreNotice) => void) {
      store.say = listener
      return () => {}
    },
  }
  const write = (how: string) => (text: string, button?: Button) => void said.push({ how, text, button })
  const toasts = {
    showToast: write('toast'),
    showNotice: write('notice'),
    showFriendsDeed: write('deed'),
    showLostWords: (text: string, words: string) => void said.push({ how: `lost ${words}`, text }),
    sayGone: (name: string, words: string) => void said.push({ how: 'gone', text: `${name}: ${words}` }),
  }
  new StoreNotices({
    store: store as unknown as StoreNoticesHost['store'],
    toasts: toasts as unknown as StoreNoticesHost['toasts'],
    friend: () => 'Mia',
    focus: () => null,
    isPaintingWith: (id) => id === paintsWith,
    paintOnMap: (id) => void did.push(`paint ${id}`),
    openEntity: (id) => void did.push(`open ${id}`),
  })
  return { store, said, did }
}

export default async () => {
  await describe('what the store has to say', async () => {
    await it('comes with the button that sets it right', async () => {
      const { store, said, did } = setUp()
      store.say({ kind: 'entity-save-failed', entityId: 'shop', name: 'Shop' })
      store.say({ kind: 'sprite-set-imported', name: 'Plum', tilesetId: 'plum' })
      expect(said.map(({ button }) => button?.label)).toStrictEqual(['Open', 'Paint with it'])
      for (const { button } of said) button?.press()
      expect(did).toStrictEqual(['open shop', 'paint plum'])
    })

    await it('names who needs a newer Maker, and counts them when they are several', async () => {
      const { store, said } = setUp()
      store.say({ kind: 'of-newer-maker', names: ['Granny $&'] })
      store.say({ kind: 'of-newer-maker', names: ['Granny', 'Robot'] })
      expect(said.map(({ how, text }) => [how, text])).toStrictEqual([
        ['notice', '“Granny $&” can do something that only a newer Maker knows. It all stays in your game.'],
        [
          'notice',
          '2 of your people and things can do something that only a newer Maker knows. It all stays in your game.',
        ],
      ])
    })

    await it('is said again when saving again did not help', async () => {
      const { store, said, did } = setUp()
      store.unsaved = { kind: 'project-save-failed' }
      store.say(store.unsaved)
      said[0].button?.press()
      expect(did).toStrictEqual(['save'])
      expect(said.length).toBe(2)
      store.unsaved = null
      said[1].button?.press()
      expect(said.length).toBe(2)
    })

    await it('tells of a deleted sheet only who has it in the hand', async () => {
      const { store, said } = setUp({ paintsWith: 'plum' })
      store.say({ kind: 'sheet-deleted', name: 'Berries', spriteSetId: 'berries' })
      store.say({ kind: 'sheet-deleted', name: 'Plum', spriteSetId: 'plum' })
      expect(said.map(({ how, text }) => [how, text])).toStrictEqual([['deed', 'Mia deleted the tiles “Plum”.']])
    })

    await it('has no button for pictures nobody can paint with', async () => {
      const { store, said } = setUp()
      store.say({ kind: 'sprite-set-imported', name: 'Hero', tilesetId: null })
      expect(said.map(({ how }) => how)).toStrictEqual(['toast'])
    })

    await it('keeps the words a friend wrote over, or offers to take them back', async () => {
      const { store, said, did } = setUp()
      store.say({ kind: 'overruled', words: 'Hello', theirs: 'Bye' })
      expect(said[0].how).toBe('lost Hello')
      store.say({ kind: 'overruled', words: 'Hello', theirs: 'Bye', takeMine: () => void did.push('mine') })
      await until(() => said.length === 2)
      expect(said[1].text).toBe('Mia wrote over it. Now it says “Bye”.')
      said[1].button?.press()
      expect(did).toStrictEqual(['mine'])
    })
  })

  await describe('the words of it', async () => {
    await it('take a name as it is, and only the beginning of a long text', async () => {
      expect(noticeWords({ kind: 'sheet-back', name: '100%s $&' }, 'A%s')).toBe(
        'A%s is using “100%s $&”, so it is back.',
      )
      const long = noticeWords({ kind: 'overruled', words: 'x', theirs: 'a'.repeat(60) }, 'Mia')
      expect(long).toBe(`Mia wrote here at the same moment. Now it says “${'a'.repeat(40)}…”.`)
    })

    await it('say how many files stayed behind, and which one', async () => {
      expect(noticeWords({ kind: 'files-left-out', names: ['Tree'] }, 'Mia')).toContain('“Tree”')
      expect(noticeWords({ kind: 'files-left-out', names: ['Tree', 'Hut'] }, 'Mia')).toContain('2 files')
    })
  })
}
