/**
 * The whole of "Runaway Harvest", played by two children at one keyboard: they
 * take turns with what the story asks for, and whoever has nothing to do comes along.
 */

import { describe, expect, it } from '@gjsify/unit'
import { company, FIRST, readToTheEnd, SECOND, shareTheKeyboard } from '../../../../scripts/browser/harvest-company.mjs'
import { playToTheKing, toTheFeast } from '../utils/harvest-game.fixture.ts'
import { harvestPage } from './harvest-page.fixture.ts'
import { DOM_AVAILABLE } from './played-project.ts'

/** 30 s here, and a machine that has much to do needs longer. */
const PATIENT = { timeout: 180_000 }

export default async () => {
  await describe('"Runaway Harvest" for two', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }

    await it(
      'goes from the first word to the last',
      async () => {
        const game = await harvestPage(2)
        const { page } = game
        const children = await company(page, async () => {}, await shareTheKeyboard(page))
        await children.settle()
        await playToTheKing(children)
        await children.talk('small-king', 'cake')
        await toTheFeast(children)
        await children.settle()
        await children.talk('p-feast-granny', 'home')
        await readToTheEnd(page, children)
        expect(Object.keys(game.engine.getRuntimeSnapshot()?.players ?? {})).toStrictEqual([FIRST, SECOND])
      },
      PATIENT,
    )
  }, 200_000)
}
