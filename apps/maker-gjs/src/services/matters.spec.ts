import { describe, expect, it } from '@gjsify/unit'
import { Matter, Matters } from './matters.ts'

export default async () => {
  await describe('one matter, one message', async () => {
    const setUp = () => {
      const open: string[] = []
      const matters = new Matters<string>((toast) => void open.splice(open.indexOf(toast), 1))
      const show = (words: string) => () => {
        open.push(words)
        return words
      }
      return { matters, open, show }
    }

    await it('puts the newer one in the place of the older, and leaves other matters alone', async () => {
      const { matters, open, show } = setUp()
      matters.say(Matter.Session, show('Mia is gone'))
      matters.say(Matter.NotErased, show('The tree stays'))
      matters.say(Matter.Session, show('Mia is back'))
      expect(open).toStrictEqual(['The tree stays', 'Mia is back'])
    })

    await it('has the newer there before the older goes, so that nothing else comes up in between', async () => {
      const { matters, open, show } = setUp()
      matters.say(Matter.NotErased, show('one'))
      matters.say(Matter.NotErased, () => {
        expect(open).toStrictEqual(['one'])
        return show('two')()
      })
      expect(open).toStrictEqual(['two'])
    })

    await it('takes away what is settled, once', async () => {
      const { matters, open, show } = setUp()
      matters.say(Matter.EmptyMap, show('empty'))
      matters.say(Matter.NotErased, show('stays'))
      matters.settle(Matter.EmptyMap, Matter.ThingInHand)
      matters.settle(Matter.EmptyMap)
      expect(open).toStrictEqual(['stays'])
    })

    await it('asks after each change whether a matter is over', async () => {
      const { matters, open, show } = setUp()
      let isThere = true
      matters.say(Matter.NotErased, show('stays'), { isOver: () => !isThere })
      matters.say(Matter.EmptyMap, show('empty'))
      matters.refresh()
      expect(open).toStrictEqual(['stays', 'empty'])
      isThere = false
      matters.refresh()
      expect(open).toStrictEqual(['empty'])
    })

    await it('takes away what was said of a game together with the game', async () => {
      const { matters, open, show } = setUp()
      matters.say(Matter.NotOpened, show('of this game'))
      matters.say(Matter.Session, show('of the line'), { outlivesGame: true })
      matters.gameChanged()
      expect(open).toStrictEqual(['of the line'])
    })

    await it('forgets one that went by itself', async () => {
      const { matters, open, show } = setUp()
      const toast = matters.say(Matter.NotErased, show('stays'))
      let asked = 0
      matters.say(Matter.EmptyMap, show('empty'), { isOver: () => ++asked > 9 })
      matters.closed(toast)
      matters.closed('empty')
      matters.settle(Matter.NotErased)
      matters.refresh()
      expect([open, asked]).toStrictEqual([['stays', 'empty'], 0])
    })
  })
}
