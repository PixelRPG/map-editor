import type { GameProjectData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'
import { overruledNotice, removedNotice, writtenOverNotice } from './lost-words.ts'

const GAME = {
  languages: { default: 'de', others: ['en'] },
  entityLibrary: [{ id: 'sign', name: 'Schild', components: [] }],
} as unknown as GameProjectData

const name = { path: ['name'], was: 'Ann', next: 'Tom' }
const speed = { path: ['speed'], was: '1', next: '2' }

export default async () => {
  await describe('what is said of a lost edit', async () => {
    await it('has both texts, or none where nobody typed one', async () => {
      expect(overruledNotice([])).toBeNull()
      expect(overruledNotice([speed, name])).toStrictEqual({ kind: 'overruled', words: 'Ann', theirs: 'Tom' })
      expect(overruledNotice([speed])).toStrictEqual({ kind: 'overruled', words: '', theirs: '' })
    })

    await it('is nothing when the words written over were not ours', async () => {
      const takeMine = () => {}
      expect(writtenOverNotice([speed, name], () => false, takeMine)).toBeNull()
      expect(writtenOverNotice([speed], () => true, takeMine)).toBeNull()
      const gone = { path: ['name'], was: 'Ann', next: undefined }
      expect(writtenOverNotice([gone], (words) => words === 'Ann', takeMine)).toStrictEqual({
        kind: 'overruled',
        words: 'Ann',
        theirs: '',
        takeMine,
      })
    })

    await it('calls a removed record by its name in the first language, with each new text once', async () => {
      const before = { id: 'q', title: { de: 'Alt', en: 'Old' }, note: 'x' }
      const after = { id: 'q', title: { de: 'Neu', en: 'New' }, note: 'New' }
      expect(removedNotice({ what: after, changes: [{ before, after }] }, GAME)).toStrictEqual({
        kind: 'removed-under',
        name: 'Neu',
        words: 'Neu\nNew',
      })
    })

    await it('calls a thing on a map by its kind until it has a name of its own', async () => {
      const placed = { id: 'p', layerId: 'l', tileX: 1, tileY: 1, defId: 'sign' }
      expect(removedNotice({ what: placed, changes: [{ before: null, after: placed }] }, GAME)).toStrictEqual({
        kind: 'removed-under',
        name: 'Schild',
        words: '',
      })
    })
  })
}
