import { describe, expect, it } from '@gjsify/unit'

import { GameNameQuestion } from './game-name-question.ts'

/** A game called `name` in an app that calls new ones "Neues Spiel", and how often its name was asked for. */
function openGame(name: string | null, seen: string[] = []) {
  const rig = { name, asked: 0 }
  const store = { isSeen: (id: string) => seen.includes(id), markSeen: (id: string) => void seen.push(id) }
  const question = new GameNameQuestion({
    ...store,
    game: () => (rig.name === null ? null : { id: 'mine', name: rig.name }),
    newName: () => 'Neues Spiel',
    offer: () => rig.asked++,
  })
  return { rig, question }
}

export default async () => {
  await describe('What is your game called?', async () => {
    await it('is asked after the first run to the end, once, and not on the end page', async () => {
      const seen: string[] = []
      const { rig, question } = openGame('Neues Spiel', seen)
      question.runEnded()
      question.endReached()
      expect(rig.asked).toBe(0)
      question.runEnded()
      expect(rig.asked).toBe(1)
      question.endReached()
      question.runEnded()
      question.shared()
      expect(rig.asked).toBe(1)
      expect(openGame('Neues Spiel', seen).rig.asked).toBe(0)
    })

    await it('is asked when it is shared, also of the second game', async () => {
      const { rig, question } = openGame('Neues Spiel 2')
      question.shared()
      expect(rig.asked).toBe(1)
    })

    await it('is not asked of a game with a name of its own, or without one open', async () => {
      for (const name of ['Omas Brille', 'Neues Spiel von Mia', 'Neues Spielzeug', null]) {
        const { rig, question } = openGame(name)
        question.shared()
        expect(rig.asked).toBe(0)
      }
    })
  })
}
