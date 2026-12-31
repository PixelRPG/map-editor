/** What had the focus at a breakpoint is disposed before the breakpoint's bin is freed. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

import type { Field } from './last-focus.probe.ts'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
const GONE = { disposed: 1, whileWhole: true, isInPlace: true }

export default async () => {
  await describe('what had the focus at a breakpoint', async () => {
    const probe = isGjs ? await import('./last-focus.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display')
      return
    }

    const fields: Field[] = ['button', 'entry', 'row', 'number', 'text']
    for (const field of fields) {
      await it(`is disposed with its dialog: ${field}`, async () => {
        expect(await probe.inDialog(field)).toStrictEqual(GONE)
      })
    }

    // A row a friend deleted, one that was built anew, or a dialog that clears its list as it closes.
    for (const thrownAway of ['before', 'as it closes'] as const) {
      for (const field of ['button', 'entry'] as const) {
        await it(`is disposed with a dialog that threw it away: ${thrownAway}, ${field}`, async () => {
          expect(await probe.inDialog(field, { thrownAway })).toStrictEqual(GONE)
        })
      }
    }

    await it('is disposed as the row itself, without anything around it', async () => {
      expect(await probe.inRowThrownAway()).toBe(1)
    })

    await it('is disposed with a window that threw it away', async () => {
      expect(await probe.inPageOfWindow()).toBe(1)
    })

    for (const field of ['button', 'entry'] as const) {
      await it(`is disposed inside another that had it: ${field}`, async () => {
        expect(await probe.inWhatHadTheFocus(field)).toStrictEqual({ around: 1, field: 1 })
      })
    }

    await it('is disposed with its window', async () => {
      expect(await probe.inClosedWindow('entry')).toStrictEqual(GONE)
    })

    await it('stays when no breakpoint switched', async () => {
      expect((await probe.inDialog('entry', { staysWide: true })).disposed).toBe(0)
    })

    await it('stays when it moved out of the dialog', async () => {
      expect((await probe.inDialog('button', { movesOut: true })).disposed).toBe(0)
    })

    await it('stays when the dialog opens again', async () => {
      expect((await probe.inDialog('entry', { isKept: true })).disposed).toBe(0)
    })

    await it('is not kept alive by being remembered', async () => {
      expect(await probe.fieldsAlive()).toBe(0)
    })
  })
}
