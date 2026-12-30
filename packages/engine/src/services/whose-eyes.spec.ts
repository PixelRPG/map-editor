import { describe, expect, it } from '@gjsify/unit'
import { Scene } from 'excalibur'
import { LooksOnComponent } from '../components/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { onlyWatches, whoPlaysHere, whoseEyes } from './whose-eyes.ts'

/** [whose eyes, who plays here, whether one only watches] at a device whose player is called `me`. */
function asked(looking?: LooksOnComponent) {
  const scene = new Scene()
  if (looking) SessionState.set(scene, looking)
  return [whoseEyes(scene, 'me'), whoPlaysHere(scene, 'me'), onlyWatches(scene)]
}

export default async () => {
  await describe('whose eyes a device sees with', async () => {
    await it('are those of its own player as long as the run is its own', async () => {
      expect(asked()).toStrictEqual(['me', 'me', false])
    })

    await it('are those of the one they watch where somebody only looks on, and nobody plays there', async () => {
      // The first player of every device has the same name, so theirs may be called like ours.
      expect(asked(new LooksOnComponent(null, 'me'))).toStrictEqual(['me', null, true])
      expect(asked(new LooksOnComponent(null, 'player-2'))).toStrictEqual(['player-2', null, true])
      expect(asked(new LooksOnComponent())).toStrictEqual([null, null, true])
    })

    await it('are their own again as soon as they play a hero there', async () => {
      expect(asked(new LooksOnComponent('player-2', 'me'))).toStrictEqual(['player-2', 'player-2', false])
    })
  })
}
