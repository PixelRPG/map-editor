/**
 * Every change to an animation is stored at once and named with an Undo. GJS
 * only, so it runs where there is a screen: the controller draws pictures.
 */

import { describe, expect, it, on } from '@gjsify/unit'
import type { CharacterAnimation } from '@pixelrpg/engine'

import type { CastView } from '../widgets/cast-view.ts'
import { CastController } from './cast-controller.ts'
import { noFiles } from './no-files.test-data.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'
import { sheetOf } from './sheet.fixture'

const anim = (id: string, ...sprites: number[]): CharacterAnimation => ({
  id,
  frames: sprites.map((spriteId) => ({ spriteId, duration: 100 })),
})

/** A sheet with `animations` behind the controller; `named` is what the toasts said. */
function open(...animations: CharacterAnimation[]) {
  const store = new ProjectStore(noFiles())
  const sheet = {
    version: '1',
    id: 'bird',
    name: 'Bird',
    spriteWidth: 16,
    spriteHeight: 16,
    sprites: [],
    columns: 3,
    rows: 1,
    characterAnimations: animations,
  }
  const data = { id: 'game', name: 'Game', version: '1', maps: [], entityLibrary: [], spriteSets: [] as object[] }
  data.spriteSets.push({ id: 'bird', path: './spritesets/bird.json', type: 'spriteset' })
  const spriteSets = new Map([['bird', sheetOf(sheet)]])
  const resource = { path: '/tmp/none/game-project.json', data, spriteSets, maps: new Map() }
  store.setProject({ projectPath: resource.path, scenes: [], teleports: [], resource } as unknown as LoadedProject)
  const view = new Proxy({}, { get: () => () => 0 }) as CastView
  const named: string[] = []
  let offer: UndoOffer | undefined
  const control = new CastController(view, store, {
    newThings: { reportPictureFailed() {} },
    things: {
      confirmEntityDelete() {},
      reportEntitiesDeleted() {},
      reportManyChanged() {},
      reportRenamed() {},
      reportPartRemoved() {},
      reportAnimationChange(change, id, undo) {
        named.push(`${change} ${id}`)
        offer = undo
      },
    },
  })
  const now = () =>
    Object.fromEntries(
      (store.resource?.spriteSets.get('bird')?.data?.characterAnimations ?? []).map(({ id, frames }) => [
        id,
        frames.map(({ spriteId }) => spriteId),
      ]),
    )
  return { control, named, now, undo: () => offer?.undo() }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('a change to an animation', async () => {
      await it('comes back with Undo', async () => {
        const { control, named, now, undo } = open(anim('walk-right', 0))
        control.editAnimation('bird', 'walk-right', anim('walk-right', 0, 1, 2))
        expect(now()).toStrictEqual({ 'walk-right': [0, 1, 2] })
        undo()
        expect(now()).toStrictEqual({ 'walk-right': [0] })
        control.addAnimation('bird', anim('Jump', 3))
        undo()
        control.clearAnimation('bird', 'walk-right')
        expect(now()).toStrictEqual({})
        undo()
        expect(now()).toStrictEqual({ 'walk-right': [0] })
        expect(named).toStrictEqual(['changed walk-right', 'added Jump', 'cleared walk-right'])
      })

      await it('takes a mirrored side back in one go', async () => {
        const { control, named, now, undo } = open(anim('idle-right', 0), anim('walk-right', 1, 2))
        control.mirrorSide('bird', 'left')
        expect(now()).toStrictEqual({ 'idle-right': [0], 'walk-right': [1, 2], 'idle-left': [0], 'walk-left': [1, 2] })
        undo()
        expect(now()).toStrictEqual({ 'idle-right': [0], 'walk-right': [1, 2] })
        expect(named).toStrictEqual(['changed walk-left'])
      })

      await it('is named as it is called in the end', async () => {
        const { control, named } = open(anim('Jump', 0))
        control.addAnimation('bird', anim('Jump', 1))
        expect(named).toStrictEqual(['added Jump 2'])
      })
    })
  })
}
