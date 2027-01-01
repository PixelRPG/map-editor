/**
 * Somebody types while a friend works in the same game: one table over every
 * kind of page that has a text field of the project. Needs GTK and a display.
 */

import type Adw from '@girs/adw-1'
import { describe, expect, it } from '@gjsify/unit'
import { copyMap, type EntityDefinition, TakeOverMapCommand } from '@pixelrpg/engine'

import { createTask } from '../services/tasks-edit.ts'
import type { Together } from './typing-together.probe.ts'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

interface Page {
  /** Bring its field on screen. */
  open(t: Together): void | Promise<void>
  /** The title of the row with the field. */
  row: string
  /** The words in the field at first. */
  words: string
  /** What the game of one of them has there. */
  stored(t: Together, who: 'me' | 'friend'): unknown
  /** The friend changes something else of the same kind. */
  elsewhere(t: Together): void
  /** The friend writes other words into the same place. */
  same(t: Together, words: string): void
  /** The friend removes what the field is about; not where that has a page of its own to say so. */
  remove?(t: Together): void
  /** Go away from the page. */
  leave(t: Together): void
}

const data = (t: Together, who: 'me' | 'friend') => (who === 'me' ? t.data() : t.friendsData())
const show = (t: Together, action: string, id?: string) => {
  t.window.activateAction('win', action, id)
  t.settle()
}
const entity = (t: Together, who: 'me' | 'friend', id: string) =>
  data(t, who).entityLibrary?.find((one) => one.id === id) as EntityDefinition
const routine = (t: Together, who: 'me' | 'friend', id = 'greet') => {
  const found = data(t, who).routines?.find((one) => one.id === id)
  if (!found) throw new Error('no routine')
  return found
}
const lines = (def: EntityDefinition) =>
  (def.components.find(({ type }) => type === 'dialogue') as unknown as { lines: string[] }).lines
/** The friend writes one line of the sign. */
const sayAt = (t: Together, index: number, words: string) => {
  const before = entity(t, 'friend', 'sign')
  const after = structuredClone(before)
  lines(after)[index] = words
  t.friend.upsertEntity(after, 'objects', before)
}
const section = (t: Together, name: string) => {
  t.internals._router.setView('game')
  show(t, 'game-section', name)
}
const openRoutine = (t: Together) => {
  section(t, 'routines')
  t.openRoutine('greet')
}
const changeRoutine = (t: Together, id: string, change: (routine: Routine) => void) => {
  const before = routine(t, 'friend', id)
  const after = structuredClone(before)
  change(after as unknown as Routine)
  t.friend.upsertRoutine(after, before)
}
/** The two actions of a routine, as far as the table is about them. */
interface Routine {
  name: string
  actions: [{ text: string; speaker: string }, { options: { label: string }[] }]
}
const sayBye = ({ actions: [say] }: Routine) => {
  say.text = 'Bye'
}
const rename = (name: string) => (routine: Routine) => {
  routine.name = name
}
/** A field in the first or second action of an open routine. */
const inRoutine = (step: RegExp, row: string, words: string, at: (r: Routine, set?: string) => string): Page => ({
  open: (t) => {
    openRoutine(t)
    t.unfold(step)
  },
  row,
  words,
  stored: (t, who) => at(routine(t, who) as unknown as Routine),
  elsewhere: (t) => changeRoutine(t, 'part', sayBye),
  same: (t, next) => changeRoutine(t, 'greet', (greet) => void at(greet, next)),
  remove: (t) => void t.friend.removeRoutine('greet'),
  leave: (t) => t.closeDialog(),
})

const PAGES: Record<string, Page> = {
  'the name of a thing': {
    open: (t) => show(t, 'open-object', 'sign'),
    row: 'Name',
    words: 'Sign',
    stored: (t, who) => entity(t, who, 'sign').name,
    elsewhere: (t) => void t.friend.upsertEntity({ ...entity(t, 'friend', 'chest'), name: 'Box' }, 'objects'),
    same: (t, name) => void t.friend.upsertEntity({ ...entity(t, 'friend', 'sign'), name }, 'objects'),
    remove: (t) => void t.friend.removeEntity('sign', 'objects'),
    leave: (t) => show(t, 'open-object', 'chest'),
  },
  'a line of what a thing says': {
    open: (t) => show(t, 'open-object', 'sign'),
    row: 'Line 1',
    words: 'Beware',
    stored: (t, who) => lines(entity(t, who, 'sign'))[0],
    elsewhere: (t) => sayAt(t, 1, 'Go away'),
    same: (t, words) => sayAt(t, 0, words),
    remove: (t) => void t.friend.removeEntity('sign', 'objects'),
    leave: (t) => t.internals._router.setView('game'),
  },
  'the name of a person': {
    open: async (t) => {
      show(t, 'open-character', 'tom')
      // The page reads its people anew, with their pictures.
      await t.arrive()
      show(t, 'open-character', 'tom')
    },
    row: 'Name',
    words: 'Tom',
    stored: (t, who) => entity(t, who, 'tom').name,
    elsewhere: (t) => void t.friend.upsertEntity({ ...entity(t, 'friend', 'mia'), name: 'Mila' }, 'cast'),
    same: (t, name) => void t.friend.upsertEntity({ ...entity(t, 'friend', 'tom'), name }, 'cast'),
    remove: (t) => void t.friend.removeEntity('tom', 'cast'),
    leave: (t) => t.internals._router.setView('game'),
  },
  'the title of a task': {
    open: (t) => {
      section(t, 'tasks')
      show(t, 'edit-task', 'lamp')
    },
    row: 'Title',
    words: 'lamp',
    stored: (t, who) => data(t, who).tasks?.find((one) => one.id === 'lamp')?.title,
    elsewhere: (t) => {
      const [, boat] = t.friendsData().tasks ?? []
      t.friend.upsertTask({ ...boat, title: 'Row' }, boat)
    },
    same: (t, title) => {
      const [lamp] = t.friendsData().tasks ?? []
      t.friend.upsertTask({ ...lamp, title }, lamp)
    },
    remove: (t) => void t.friend.removeTask('lamp'),
    leave: (t) => t.closeDialog(),
  },
  'the name of a routine': {
    open: openRoutine,
    row: 'Name',
    words: 'greet',
    stored: (t, who) => routine(t, who).name,
    elsewhere: (t) => changeRoutine(t, 'part', rename('leave')),
    same: (t, name) => changeRoutine(t, 'greet', rename(name)),
    remove: (t) => void t.friend.removeRoutine('greet'),
    leave: (t) => t.closeDialog(),
  },
  'what is said': inRoutine(/Hello|Theirs/, 'Text', 'Hello', ({ actions: [say] }, set) => (say.text = set ?? say.text)),
  'who says it': inRoutine(
    /Hello/,
    'Who speaks',
    'Miller',
    ({ actions: [say] }, set) => (say.speaker = set ?? say.speaker),
  ),
  'an answer': inRoutine(/Tea/, 'Answer 1', 'Yes', ({ actions: [, { options }] }, set) => {
    options[0].label = set ?? options[0].label
    return options[0].label
  }),
  'the name of the game': {
    open: (t) => section(t, 'start'),
    row: 'Name',
    words: 'P',
    stored: (t, who) => data(t, who).name,
    elsewhere: (t) => changeRoutine(t, 'part', sayBye),
    same: (t, name) => void t.friend.renameProject(name),
    leave: (t) => t.internals._router.setView('world'),
  },
  'the name of a map': {
    open: (t) => {
      t.internals._router.setView('world')
      const atlas = t.internals._atlas_view._atlas
      atlas.selectedId = 'room'
      atlas.emit('scene-selected', 'room')
      t.settle()
    },
    row: 'Name',
    words: 'room',
    stored: (t, who) => t.room(who).name,
    elsewhere: (t) => void t.friend.maps.renameMap('cave', 'Den'),
    same: (t, name) => void t.friend.maps.renameMap('room', name),
    remove: (t) => void t.friend.maps.removeMap('room'),
    leave: (t) => t.internals._router.setView('game'),
  },
  'the name of a zone': {
    open: async (t) => {
      await t.openRoom()
      t.internals._scene_editor_view._openZoneSettings('pond')
      t.settle()
    },
    row: 'Name',
    words: 'pond',
    stored: (t, who) => t.room(who).zones?.find(({ id }) => id === 'pond')?.name,
    elsewhere: (t) => void t.friendsEngine().editZone('hill', { name: 'Mount' }),
    same: (t, name) => void t.friendsEngine().editZone('pond', { name }),
    remove: (t) => void t.friendsEngine().removeZone('pond'),
    leave: (t) => t.closeDialog(),
  },
  'the name of a thing on the map': {
    open: async (t) => {
      await t.openRoom()
      show(t, 'select-placement', 'here')
      t.internals._scene_editor_view.showSheetPage('selected')
      t.settle()
    },
    row: 'Name',
    words: 'Sign',
    stored: (t, who) => t.room(who).objectPlacements?.find(({ id }) => id === 'here')?.overrides?.name ?? 'Sign',
    elsewhere: (t) => void t.friendsEngine().movePlacement('there', 5, 5),
    same: (t, name) => void t.friendsEngine().setPlacementOverrides('here', { name }),
    remove: (t) => void t.friendsEngine().removeObject('here'),
    leave: (t) => show(t, 'select-placement', 'there'),
  },
}

export default async () => {
  const probe = isGjs ? await import('./typing-together.probe.ts') : null
  for (const [name, page] of Object.entries(PAGES)) {
    await describe(`typing while a friend works: ${name}`, async () => {
      if (!probe?.hasDisplay()) {
        await it.skip('needs GJS + a display: words typed while a friend works')
        return
      }
      const t = await probe.together()
      const both = () => [page.stored(t, 'me'), page.stored(t, 'friend')]
      const twice = (words: string) => [words, words]
      /** Put the cursor behind the words, and go on typing. */
      const typeOn = async (letters: string) => {
        const text = await t.field(page.row)
        text.grab_focus()
        text.set_position(-1)
        probe.type(text, letters)
        return text
      }
      const stopTyping = async () => {
        t.window.set_focus(null)
        await t.arrive()
      }
      const shown = async () => (await t.field(page.row)).get_text()

      await it('follows the friend, but not while the cursor is in it', async () => {
        await page.open(t)
        expect(await shown()).toBe(page.words)
        await typeOn('')
        page.same(t, 'Theirs')
        await t.arrive()
        expect(await shown()).toBe(page.words)
        await stopTyping()
        expect(await shown()).toBe('Theirs')
        expect(both()).toStrictEqual(twice('Theirs'))
      })

      await it('keeps the cursor and the letters while the friend works elsewhere', async () => {
        await typeOn(' of')
        page.elsewhere(t)
        await t.arrive()
        const text = await t.field(page.row)
        expect(text.get_text()).toBe('Theirs of')
        expect(t.window.get_focus() === text).toBe(true)
        // Where the cursor is by itself: at the front it would be " usTheirs of".
        probe.type(text, ' us')
        expect(text.get_text()).toBe('Theirs of us')
        await stopTyping()
        expect(both()).toStrictEqual(twice('Theirs of us'))
      })

      await it('ends with the words of who leaves it last, for both', async () => {
        await typeOn('!')
        page.same(t, 'Mine')
        await t.arrive()
        expect(t.noteAt(await t.field(page.row))).toBe('Changed meanwhile: “Mine”')
        await stopTyping()
        expect(await shown()).toBe('Theirs of us!')
        expect(both()).toStrictEqual(twice('Theirs of us!'))
      })

      await it('shows the words of the friend after Enter on other ones', async () => {
        const text = await typeOn('.')
        text.emit('activate')
        await t.arrive()
        expect(t.noteAt(await t.field(page.row))).toBe('')
        page.same(t, 'Theirs of us!')
        await t.arrive()
        expect(await shown()).toBe('Theirs of us!')
        expect(t.noteAt(await t.field(page.row))).toBe('Changed meanwhile. You wrote: “Theirs of us!.”')
        await stopTyping()
        expect(both()).toStrictEqual(twice('Theirs of us!'))
      })

      await it('stores what is typed when the page is left', async () => {
        await typeOn('?')
        page.leave(t)
        await t.arrive()
        expect(both()).toStrictEqual(twice('Theirs of us!?'))
      })

      if (page.remove)
        await it('hands the words back when the friend removes it', async () => {
          await page.open(t)
          await typeOn('…')
          page.remove?.(t)
          await t.arrive()
          expect(t.gone.map(([, words]) => words)).toStrictEqual(['Theirs of us!?…'])
          // Whoever types on reaches nothing: no button, and no field of another thing.
          expect(t.keyboardIsOn()).toBe('nothing')
        })
      await t.close()
    })
  }
  await describe('a friend changes what is open here', async () => {
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: what a friend does to an open page')
      return
    }
    const shared = async (run: (t: Together) => Promise<void>) => {
      const t = await probe.together()
      try {
        await run(t)
      } finally {
        await t.close()
      }
    }

    await it('the Selected page follows a thing the friend moves', async () => {
      await shared(async (t) => {
        await PAGES['the name of a thing on the map'].open(t)
        expect(t.rows('2 from the left, 3 from the top').length).toBe(1)
        t.friendsEngine().movePlacement('here', 5, 1)
        await t.arrive()
        expect(t.rows('2 from the left, 3 from the top').length).toBe(0)
        expect(t.rows('5 from the left, 1 from the top').length).toBe(1)
      })
    })

    await it('Info shows the name the friend gave the game', async () => {
      await shared(async (t) => {
        section(t, 'about')
        const names = () => t.rows('Name').map(({ subtitle }) => subtitle)
        expect(names()).toStrictEqual(['P'])
        t.friend.renameProject('Forest')
        await t.arrive()
        expect(names()).toStrictEqual(['Forest'])
      })
    })

    await it('an open list ticks what the friend picked', async () => {
      await shared(async (t) => {
        await PAGES['the name of a zone'].open(t)
        t.rows('Mood')[0].activate()
        t.settle()
        expect(t.ticked()).toStrictEqual(['Same as the map'])
        t.friendsEngine().editZone('pond', { mood: 'night' })
        await t.arrive()
        expect(t.ticked()).toStrictEqual(['Night'])
        t.closeDialog()
      })
    })

    await describe('in an open dialog', async () => {
      await it('says what is gone, and hands out what was typed', async () => {
        await shared(async (t) => {
          const task = PAGES['the title of a task']
          await task.open(t)
          t.friend.removeTask('lamp')
          await t.arrive()
          expect(t.window.get_visible_dialog() === null).toBe(true)
          expect(t.notices()).toStrictEqual([['Tom removed “lamp”.', null]])
        })
        await shared(async (t) => {
          const routine = PAGES['what is said']
          await routine.open(t)
          const text = await t.field(routine.row)
          text.grab_focus()
          text.set_text('A long story')
          t.friend.removeRoutine('greet')
          await t.arrive()
          expect(t.notices()).toStrictEqual([['Tom removed “greet”.', 'Copy my words']])
          t.pressNotice()
          expect(await t.clipboard()).toBe('A long story')
        })
      })
    })

    await it('gives back what was stored and what was typed in one message', async () => {
      await shared(async (t) => {
        const routine = PAGES['what is said']
        await routine.open(t)
        const text = await t.field(routine.row)
        text.grab_focus()
        text.set_text('A long story')
        const mine = t.internals._projectStore
        mine.upsertRoutine({ ...mine.routines()[0], name: 'Wave' })
        // It is not there yet when the friend removes it.
        t.friend.removeRoutine('greet')
        await t.arrive()
        expect(t.notices()).toStrictEqual([['Tom removed “Wave”.', 'Copy my words']])
        t.pressNotice()
        expect((await t.clipboard())?.split('\n').toSorted()).toStrictEqual(['A long story', 'Wave'])
      })
    })

    await it('names the one of several friends who removed the thing that is open', async () => {
      await shared(async (t) => {
        const line = PAGES['the name of a thing on the map']
        await line.open(t)
        // With several friends there is a name only while the edit of one goes in.
        const collab = t.internals._session.connectedCollab()
        Object.defineProperty(collab, 'peerName', { get: () => collab?.authorName ?? null })
        line.remove(t)
        await t.arrive()
        expect(t.notices().map(([words]) => words)).toStrictEqual(['Tom removed “Sign”.'])
      })
    })

    await it('says that the open thing is gone when the map of the host has none', async () => {
      await shared(async (t) => {
        const line = PAGES['the name of a thing on the map']
        await line.open(t)
        const engine = t.myEngine()
        const map = t.internals._projectStore.mapDatas().find(({ id }) => id === engine.currentMapId)
        if (!map) throw new Error('no map is open')
        const copy = copyMap(map)
        const objectPlacements = copy.objectPlacements?.filter(({ id }) => id !== 'here')
        engine.applyRemote({ command: new TakeOverMapCommand({ ...copy, objectPlacements }), direction: 'apply' }, [])
        await t.arrive()
        expect(t.notices().map(([words]) => words)).toStrictEqual(['“Sign” is gone.'])
      })
    })

    await it('gives back the first name a thing of the map got, by that name', async () => {
      await shared(async (t) => {
        const line = PAGES['the name of a thing on the map']
        await line.open(t)
        const text = await t.field(line.row)
        text.grab_focus()
        text.set_text('Gate')
        text.emit('activate')
        expect(line.stored(t, 'me')).toBe('Gate')
        line.remove(t)
        await t.arrive()
        expect(t.notices()).toStrictEqual([['Tom removed “Gate”.', 'Copy my words']])
        t.pressNotice()
        expect(await t.clipboard()).toBe('Gate')
      })
    })

    await it('says who wrote over a name that was left already, and puts it back on a press', async () => {
      await shared(async (t) => {
        t.internals._projectStore.renameProject('Forest')
        await t.arrive()
        t.friend.isWritingOver = () => true
        t.friend.renameProject('Meadow')
        await t.arrive()
        expect(t.notices().map(([, button]) => button)).toStrictEqual(['Take mine'])
        t.pressNotice()
        await t.arrive()
        expect([t.data().name, t.friendsData().name]).toStrictEqual(['Forest', 'Forest'])
        expect(t.notices()).toStrictEqual([])
      })
    })

    await it('Play has the words that are being typed', async () => {
      await shared(async (t) => {
        const line = PAGES['the name of a thing on the map']
        await line.open(t)
        const text = await t.field(line.row)
        text.grab_focus()
        text.set_text('Signpost')
        const engine = t.internals._engineCtl.engine as { setRuntimeMode(playing: boolean): void }
        const atStart: unknown[] = []
        engine.setRuntimeMode = () => void atStart.push(line.stored(t, 'me'))
        show(t, 'play')
        expect(atStart).toStrictEqual(['Signpost'])
      })
    })

    await it('says nothing about what one removes oneself', async () => {
      await shared(async (t) => {
        await PAGES['the name of a thing'].open(t)
        show(t, 'delete-thing', 'sign')
        // It stands on a map, so the app asks first.
        const asked = t.window.get_visible_dialog() as Adw.AlertDialog | null
        asked?.emit('response', 'confirm')
        await t.arrive()
        expect(entity(t, 'me', 'sign')).toBe(undefined)
        expect(t.gone).toStrictEqual([])
      })
    })

    await it('the open rename of a layer goes on when the friend adds one', async () => {
      await shared(async (t) => {
        await t.openRoom()
        t.internals._scene_editor_view.showSheetPage('layers')
        t.settle()
        const roof = () => t.layerRows().find(({ layerName }) => layerName === 'roof')
        roof()?.beginRename()
        const entry = t.window.get_focus() as Parameters<typeof probe.type>[0]
        entry.set_position(-1)
        probe.type(entry, ' of')
        t.friendsEngine().renameLayer('ground', 'grass')
        await t.arrive()
        probe.type(t.window.get_focus() as typeof entry, ' tin')
        t.window.set_focus(null)
        await t.arrive()
        for (const who of ['me', 'friend'] as const)
          expect(t.room(who).layers.map(({ name }) => name)).toStrictEqual(['grass', 'roof of tin'])
      })
    })

    await it('Follow goes to the friend at once, also from another page to the map open last', async () => {
      await shared(async (t) => {
        await t.openRoom()
        await t.friendIsOn('room')
        t.internals._router.setView('game')
        t.settle()
        expect(t.follow(t.friendsId())).toBe(true)
        await t.arrive()
        expect(t.view()).toBe('map')
      })
    })

    await it('empties the hand when the friend deletes the thing in it, and says who did', async () => {
      await shared(async (t) => {
        await t.openRoom()
        show(t, 'set-object-brush', 'chest')
        t.friend.removeEntity('tom', 'cast')
        await t.arrive()
        expect([t.tool(), t.notices()]).toStrictEqual(['object', []])
        t.friend.removeEntity('chest', 'cast')
        await t.arrive()
        expect(t.tool()).toBe('select')
        expect(t.notices().map(([words]) => words)).toStrictEqual(['Tom removed “Chest”.'])
      })
    })

    await it('tells of the maps a friend deletes and brings back, on the World page only', async () => {
      await shared(async (t) => {
        const says = () => t.notices().map(([words]) => words)
        t.internals._router.setView('library')
        const hut = t.friend.maps.createMap('Hut', { columns: 4, rows: 4 })
        await t.arrive()
        expect(says()).toStrictEqual([])
        t.internals._router.setView('world')
        const cave = t.friend.maps.createMap('Cave', { columns: 4, rows: 4 })
        await t.arrive()
        expect(says()).toStrictEqual(['Tom added the map “Cave”.'])
        for (const id of [hut, cave]) t.friend.maps.removeMap(id ?? '')
        await t.arrive()
        expect(says()).toStrictEqual(['Tom deleted 2 maps.'])
        t.friend.maps.bringMapBack(hut ?? '')
        await t.arrive()
        expect(says()).toStrictEqual(['Tom deleted the map “Cave”.\nTom brought back the map “Hut”.'])
      })
    })

    await it('says that what a friend removed is back', async () => {
      await shared(async (t) => {
        const page = PAGES['the name of a thing']
        await page.open(t)
        const sign = { ...entity(t, 'friend', 'sign') }
        page.remove(t)
        await t.arrive()
        expect(t.notices().map(([words]) => words)).toStrictEqual(['Tom removed “Sign”.'])
        t.friend.upsertEntity(sign, 'objects')
        await t.arrive()
        expect(t.notices().map(([words]) => words)).toStrictEqual(['“Sign” is back'])
      })
    })

    await it('Undo says which friend changed it since', async () => {
      await shared(async (t) => {
        await t.openRoom()
        t.myEngine().renameLayer('roof', 'mine')
        await t.arrive()
        t.friendsEngine().renameLayer('roof', 'theirs')
        await t.arrive()
        show(t, 'undo')
        expect(t.undoSays()).toBe('Tom changed this. Nothing was undone.')
        show(t, 'redo')
        expect(t.undoSays()).toBe('Tom changed this. Nothing was redone.')
      })
    })

    await it('the row of a layer stays when the friend renames another', async () => {
      await shared(async (t) => {
        await t.openRoom()
        t.internals._scene_editor_view.showSheetPage('layers')
        t.settle()
        const before = t.layerRows()
        t.friendsEngine().renameLayer('ground', 'grass')
        await t.arrive()
        const now = t.layerRows()
        expect(now.map(({ layerName }) => layerName).sort()).toStrictEqual(['grass', 'roof'])
        expect(now.every((row) => before.includes(row))).toBe(true)
      })
    })

    await describe('the task of a dialog', async () => {
      await it('names the flag of a task after its finished title', async () => {
        await shared(async (t) => {
          section(t, 'tasks')
          createTask(t.internals._projectStore, 'Lantern', (title) => `${title}: done`)
          await t.arrive()
          const made = () => t.friendsData().flags?.map(({ name }) => name)
          expect(made()).toStrictEqual(['Lit', 'Lantern: done'])
          const task = t.data().tasks?.at(-1)?.id ?? ''
          show(t, 'edit-task', task)
          const title = await t.field('Title')
          title.grab_focus()
          title.set_position(-1)
          for (const letter of ' of the mill') {
            probe.type(title, letter)
            t.friend.renameProject(`Game${letter}`)
            await t.arrive()
            expect(made()).toStrictEqual(['Lit', 'Lantern: done'])
          }
          t.closeDialog()
          await t.arrive()
          expect(made()).toStrictEqual(['Lit', 'Lantern of the mill: done'])
        })
      })
    })

    await it('quits on Ctrl+Q while a dialog is open', async () => {
      await shared(async (t) => {
        const before = t.quits()
        expect(t.pressCtrl(probe.KEY_Q)).toBe(false)
        await PAGES['the title of a task'].open(t)
        expect(t.pressCtrl(probe.KEY_Q)).toBe(true)
        expect(t.quits() - before).toBe(1)
      })
    })
  })
}
