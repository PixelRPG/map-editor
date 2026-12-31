import { describe, expect, it } from '@gjsify/unit'

import { LaidOutGame } from './laid-out-game.ts'

function laidOut() {
  const lays: PromiseWithResolvers<string>[] = []
  const game = new LaidOutGame(() => {
    const lay = Promise.withResolvers<string>()
    lays.push(lay)
    return lay.promise
  })
  const got: string[] = []
  const ask = (who: string) =>
    game.get().then(
      (files) => got.push(`${who}: ${files}`),
      () => got.push(`${who}: nothing`),
    )
  return { game, lays, got, ask }
}

const settled = () => new Promise((done) => setTimeout(done, 0))

export default async () => {
  await describe('the game as browsers fetch it', async () => {
    await it('is laid out once for everybody in a run', async () => {
      const { lays, got, ask } = laidOut()
      const both = [ask('Fox'), ask('Owl')]
      lays[0].resolve('first')
      await Promise.all(both)
      await ask('Bear')
      expect([lays.length, got]).toStrictEqual([1, ['Fox: first', 'Owl: first', 'Bear: first']])
    })

    await it('is given to nobody while it is built, and is another one in the next run', async () => {
      const { game, lays, got, ask } = laidOut()
      const early = ask('Fox')
      game.rest()
      // Laid out for a run that is over by now.
      lays[0].resolve('first')
      const late = ask('Owl')
      await settled()
      expect([lays.length, got]).toStrictEqual([1, []])
      game.renew()
      await settled()
      expect(lays.length).toBe(2)
      lays[1].resolve('second')
      await Promise.all([early, late])
      expect(got.sort()).toStrictEqual(['Fox: second', 'Owl: second'])
    })

    await it('is no failure for anybody when only the game of the run before could not be laid out', async () => {
      const { game, lays, got, ask } = laidOut()
      const fox = ask('Fox')
      game.rest()
      lays[0].reject(new Error('no room'))
      game.renew()
      await settled()
      expect([lays.length, got]).toStrictEqual([2, []])
      lays[1].resolve('second')
      await fox
      expect(got).toStrictEqual(['Fox: second'])
    })

    await it('waits on when the next run is over before anything was laid out', async () => {
      const { game, lays, got, ask } = laidOut()
      game.rest()
      const fox = ask('Fox')
      game.renew()
      game.rest()
      await settled()
      expect([lays.length, got]).toStrictEqual([0, []])
      game.renew()
      await settled()
      lays[0].resolve('third')
      await fox
      expect(got).toStrictEqual(['Fox: third'])
    })

    await it('is tried once more by whoever comes later when it could not be laid out', async () => {
      const { lays, got, ask } = laidOut()
      const both = [ask('Fox'), ask('Owl')]
      lays[0].reject(new Error('no room'))
      await Promise.all(both)
      expect([lays.length, got]).toStrictEqual([1, ['Fox: nothing', 'Owl: nothing']])
      const bear = ask('Bear')
      lays[1].resolve('second')
      await bear
      expect(got.at(-1)).toBe('Bear: second')
    })
  })
}
