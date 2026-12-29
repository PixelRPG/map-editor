import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('New thing dialog', async () => {
    const probe = isGjs ? await import('./new-thing-dialog.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the cards under the keyboard')
      return
    }

    await it('opens the card the keyboard is on', async () => {
      expect(probe.enterOnFirstCard()).toBe('Person')
    })

    await it('opens a new gate with the key that waits for one', async () => {
      expect(probe.gateKey('toms')).toBe('toms')
      expect(probe.gateKey()).toBe('')
    })

    await it('offers every item of the game to open a gate, not only keys', async () => {
      expect(probe.gateOffers().slice(0, 3)).toStrictEqual(['A new key', 'Ticket', "Tom's key"])
    })

    await it('offers the switches of the game and a new one beside them', async () => {
      expect(probe.gateOffers().slice(3)).toStrictEqual(['Lever', 'A new switch'])
      expect(['Ticket', 'Lever', 'A new switch', 'A new key'].map(probe.gateOpenedBy)).toStrictEqual([
        { itemId: 'ticket' },
        { switchFlag: 'lever-is-on' },
        { switchFlag: '' },
        { itemId: '' },
      ])
    })

    await it('gives a new item the picture that fits its name, but one the game has keeps its own', async () => {
      expect(probe.newItemCalled('Fish')).toBe('town 7')
      expect(probe.newItemCalled('net')).toBe(null)
      expect(probe.newItemCalled('')).toBe(null)
    })

    await it('says that no picture has the name somebody typed', async () => {
      const said = 'No picture has this name. Tap to choose one.'
      const names = ['Zorp', 'Fish', 'Net', '']
      expect(probe.pictureNotes(names, true)).toStrictEqual(['A set', said, 'A set', 'A set', 'A set'])
      expect(probe.pictureNotes(['Zorp'], false)).toStrictEqual([
        'A set',
        'No picture has this name. Click to choose one.',
      ])
    })

    await it('says which item it will be as soon as its name is one the game has', async () => {
      expect(probe.itemRowSays(['Zorp', 'net ', 'Nets'])).toStrictEqual(['A new one', 'Net', 'A new one'])
    })

    await it('makes a weapon with a name, a picture to come and a strength', async () => {
      expect(probe.newWeapon()).toStrictEqual({
        rows: ['Name', 'Picture', 'Stronger attacks'],
        note: 'Comes with it',
        given: { name: 'Sword', strength: 1, itemId: '' },
      })
      // One of the game is as strong as it is.
      expect(probe.newWeapon('Axe').rows).toStrictEqual(['Name', 'Which item is it?', 'Picture'])
    })

    await it('offers a few pictures at once, for a name that no picture has', async () => {
      expect(await probe.fewPictures('Zorp')).toStrictEqual({
        words: ['Fish fishes', 'Coins coin money gold'],
        picked: 'town 2',
      })
      expect((await probe.fewPictures('Net')).words).toStrictEqual([])
    })

    await it('asks what is in a new chest, or leaves it for later', async () => {
      expect(probe.newChest('Bell')).toBe('bell')
      expect(probe.newChest(null)).toBe('')
    })

    await it('puts a new item into a new chest with the picture it was shown with', async () => {
      const newItemPicture = { spriteSetId: 'town', ids: [4] }
      expect(await probe.newChestWithNew('Fish')).toStrictEqual({ newItem: 'Fish', newItemPicture })
      expect(await probe.newChestWithNew('Zorp')).toStrictEqual({ newItem: 'Zorp', newItemPicture: undefined })
    })

    await it('shows what the items for a chest look like', async () => {
      expect(await probe.chestPictures()).toStrictEqual(['Bell: town 4', 'Rope: '])
    })

    await it('keeps the look of a new enemy whatever it is to do', async () => {
      expect(probe.newEnemyThatDoes(0)).toStrictEqual({ behaviour: 'chase', figure: 'plum' })
      expect(probe.newEnemyThatDoes(1)).toStrictEqual({ behaviour: 'stationary', figure: 'plum' })
      expect(probe.newEnemyThatDoes(2)).toStrictEqual({ behaviour: 'patrol', figure: 'plum' })
    })

    await it('marks the name it suggests, and never one that somebody types', async () => {
      expect(await probe.markedAfter(null)).toBe('Person')
      expect(await probe.markedAfter('Jon')).toBe('')
    })

    await it('lets a person choose how a new person looks', async () => {
      const { asked, offered, suggested, created } = probe.newPersonWithFigure('people-granny')
      expect(asked).toStrictEqual(['npc'])
      expect(offered).toStrictEqual(['people-merchant', 'people-granny', 'people-child'])
      expect(suggested).toBe('people-merchant')
      expect(created).toStrictEqual({ template: 'npc', behaviour: 'still', figure: 'people-granny' })
    })

    await it('shows six figures at once and the others when asked, but always the one that is picked', async () => {
      expect(probe.figuresAtOnce(6)).toMatchObject({ first: 6, isOffered: false })
      expect(probe.figuresAtOnce(10)).toStrictEqual({
        first: 6,
        isOffered: true,
        after: 10,
        focused: 'figure 7',
        picked: 'figure 1',
      })
      expect(probe.figuresAtOnce(10, 8)).toMatchObject({ first: 10, isOffered: false, picked: 'figure 9' })
    })

    await it('takes a picture of your own for everything that is to be seen', async () => {
      for (const template of ['npc', 'enemy', 'chest', 'door', 'item']) {
        const { isAsked, isOwn } = probe.newThingWithOwnPicture(template, [])
        expect([template, isAsked, isOwn]).toStrictEqual([template, true, true])
      }
      expect(probe.newThingWithOwnPicture('trigger', []).isAsked).toBe(false)
      const beside = probe.newThingWithOwnPicture('npc', ['people-granny'])
      expect(beside).toStrictEqual({ isAsked: true, figure: undefined, isOwn: true })
    })

    await it('shows what a new door will look like, as it does for a person', async () => {
      expect(probe.lookOfNew('door')).toStrictEqual({ picked: 'door', figure: undefined })
      expect(probe.lookOfNew('trigger')).toStrictEqual({ picked: undefined, figure: undefined })
    })

    await it('lets you go back from your own picture to a figure', async () => {
      const back = probe.newThingWithOwnPicture('npc', ['people-granny'], true)
      expect(back).toStrictEqual({ isAsked: true, figure: 'people-granny', isOwn: false })
    })

    await it('names a thing to pick up after the item it gives, unless somebody typed a name', async () => {
      expect(probe.newItemThing(1)).toStrictEqual({ name: 'Sword', itemId: 'sword' })
      expect(probe.newItemThing(1, 'Old sword')).toStrictEqual({ name: 'Old sword', itemId: 'sword' })
      expect(probe.newItemThing(0, 'Shield')).toStrictEqual({ name: 'Shield', itemId: '' })
    })
  })
}
