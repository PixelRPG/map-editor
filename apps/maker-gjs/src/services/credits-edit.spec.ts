import { type CreditEntry, creditName, type GameProjectData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import {
  addCredit,
  creditAi,
  creditDraftProblems,
  creditFromDraft,
  draftOfCredit,
  emptyCreditDraft,
  newCreditId,
  removeCredit,
  removeCreditWithUndo,
  restoreCredit,
  replaceCredit,
  safeCreditUrl,
} from './credits-edit.ts'
import type { UndoOffer } from './undo-toasts.ts'

const a: CreditEntry = { id: 'a', role: 'art', name: 'Forest tiles', license: 'CC0', url: 'https://example.org/a' }
const b: CreditEntry = { id: 'b', role: 'music', name: 'Theme' }

export default async () => {
  await describe('credit drafts', async () => {
    await it('needs a name, and rejects a url that is not http(s)', async () => {
      const d = emptyCreditDraft()
      expect(creditDraftProblems(d)).toStrictEqual({ nameMissing: true, urlInvalid: false })
      expect(creditDraftProblems({ ...d, name: '  ' }).nameMissing).toBe(true)
      expect(creditDraftProblems({ ...d, name: 'x', url: 'ftp://example.org' }).urlInvalid).toBe(true)
      expect(creditDraftProblems({ ...d, name: 'x', url: 'javascript:alert(1)' }).urlInvalid).toBe(true)
      expect(creditDraftProblems({ ...d, name: 'x', url: 'example.org' }).urlInvalid).toBe(true)
      expect(creditDraftProblems({ ...d, name: 'x', url: ' https://example.org ' })).toStrictEqual({
        nameMissing: false,
        urlInvalid: false,
      })
    })

    await it('trims and leaves empty optional fields out', async () => {
      const entry = creditFromDraft({ name: ' Tiles ', role: 'art', license: ' ', url: '' }, { id: 'x' })
      expect(entry).toStrictEqual({ id: 'x', role: 'art', name: 'Tiles' })
    })

    await it('round-trips an entry through a draft', async () => {
      expect(creditFromDraft(draftOfCredit(a), a)).toStrictEqual(a)
      expect(creditFromDraft(draftOfCredit(b), b)).toStrictEqual(b)
    })
  })

  await describe('safeCreditUrl', async () => {
    await it('passes http(s) and nothing else', async () => {
      expect(safeCreditUrl('https://example.org/x')).toBe('https://example.org/x')
      expect(safeCreditUrl('http://example.org')).toBe('http://example.org')
      expect(safeCreditUrl('file:///etc/passwd')).toBe(null)
      expect(safeCreditUrl('javascript:alert(1)')).toBe(null)
      expect(safeCreditUrl('not a url')).toBe(null)
      expect(safeCreditUrl(undefined)).toBe(null)
    })
  })

  await describe('credit list edits', async () => {
    await it('adds at the end without touching the input', async () => {
      const list = [a]
      expect(addCredit(list, b).map((c) => c.id)).toStrictEqual(['a', 'b'])
      expect(list.length).toBe(1)
    })

    await it('replaces in place, keeping the order', async () => {
      const next = replaceCredit([a, b], { ...a, name: 'Renamed' })
      expect(next.map((c) => c.name)).toStrictEqual(['Renamed', 'Theme'])
    })

    await it('keeps an edit whose entry a peer removed meanwhile', async () => {
      expect(replaceCredit([b], a).map((c) => c.id)).toStrictEqual(['b', 'a'])
    })

    await it('removes one entry', async () => {
      expect(removeCredit([a, b], 'a')).toStrictEqual([b])
    })

    await it('reports nothing to remove for an unknown id', async () => {
      expect(removeCredit([a], 'zzz')).toBe(null)
    })

    await it('takes back the one removal, and only while that credit is gone', async () => {
      const data: { credits?: CreditEntry[] } = { credits: [a, b] }
      const store = {
        data: data as GameProjectData,
        setCredits: (credits: readonly CreditEntry[]) => {
          data.credits = [...credits]
        },
      }
      const offers: UndoOffer[] = []
      removeCreditWithUndo(store, { reportCreditRemoved: (_name, offer) => void offers.push(offer) }, 'a')
      const [offer] = offers
      const was = offer.left()
      store.setCredits([b, { ...b, id: 'later' }])
      expect(offer.left()).toBe(was)
      offer.undo()
      expect(data.credits?.map((credit) => credit.id)).toStrictEqual(['a', 'b', 'later'])
      expect(offer.left() === was).toBe(false)
    })

    await it('puts a removed entry back in its place, beside one added since', async () => {
      const later = { ...b, id: 'later' }
      expect(restoreCredit([b, later], a, 0)).toStrictEqual([a, b, later])
      expect(restoreCredit([], b, 1)).toStrictEqual([b])
    })
  })

  await describe('creditAi', async () => {
    const storeWith = (credits: CreditEntry[]) => {
      const data: Pick<GameProjectData, 'credits' | 'properties'> = { credits, properties: { author: 'Mina' } }
      return {
        data: data as GameProjectData,
        setCredits(next: readonly CreditEntry[]) {
          data.credits = [...next]
        },
        editProjectProperties(more: NonNullable<GameProjectData['properties']>) {
          data.properties = { ...data.properties, ...more }
        },
      }
    }

    await it('adds one line without a licence, in the language of the app, and the player reads their own', async () => {
      const store = storeWith([a])
      expect(creditAi(store, {}, 'de')).toBe(true)
      const line = { id: 'drawn-with-ai', role: 'art' as const, name: 'Bilder, gezeichnet mit einer KI' }
      expect(store.data.credits).toStrictEqual([a, line])
      expect(creditName(line)).toStrictEqual({ en: 'Pictures drawn with an AI', de: 'Bilder, gezeichnet mit einer KI' })
      expect(creditAi(store, {}, 'de')).toBe(false)
      expect(store.data.properties?.author).toBe('Mina')
    })

    await it('does not bring the line back to who deleted or reworded it', async () => {
      const store = storeWith([a])
      creditAi(store, {}, 'en')
      const [, line] = store.data.credits ?? []
      const reworded = [a, { ...line, name: 'Mina and her robot', license: 'CC0' }]
      store.setCredits(reworded)
      expect(creditAi(store, {}, 'en')).toBe(false)
      expect(store.data.credits).toStrictEqual(reworded)
      store.setCredits([a])
      expect(creditAi(store, {}, 'en')).toBe(false)
      expect(store.data.credits).toStrictEqual([a])
    })

    await it('adds nothing for a sheet that says who made it', async () => {
      const store = storeWith([a])
      expect(creditAi(store, { properties: { author: 'Mina' } }, 'en')).toBe(false)
      expect(store.data.credits).toStrictEqual([a])
    })
  })

  await describe('newCreditId', async () => {
    await it('skips an id the list already uses', async () => {
      const draws = [0.5, 0.5, 0.25]
      const random = () => draws.shift() ?? 0.75
      const first = newCreditId([], () => 0.5)
      const id = newCreditId([{ id: first, role: 'art', name: 'x' }], random)
      expect(id === first).toBe(false)
      expect(id.startsWith('credit-')).toBe(true)
    })
  })
}
