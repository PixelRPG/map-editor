/**
 * New pictures on the sheet of a figure, with real picture files: for the one
 * who adds them, for a friend who does the same in that moment, and with Undo.
 * GJS only, so it runs from `test.display.mts`.
 */

import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import {
  type CharacterAnimation,
  createConnectedSessionPair,
  type ProjectOp,
  SpriteSetResource,
  type SpriteSetData,
} from '@pixelrpg/engine'
import type { NewPicture } from '@pixelrpg/gjs'
import { type PictureFile, pixelsOf, readPictureFile, textureOf } from '@pixelrpg/gjs/drawing-picture'

import type { CastView } from '../widgets/cast-view.ts'
import { CastController } from './cast-controller.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore, type ProjectStoreNotice, type ProjectSyncSession } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

type Pixels = ReturnType<typeof pixelsOf>

function block(width: number, height: number, red: number): Pixels {
  const data = new Uint8Array(width * height * 4)
  for (let at = 0; at < data.length; at += 4) data.set([red, 60, 60, 255], at)
  return { data, width, height }
}
const png = (width: number, red: number) =>
  textureOf(block(width, 20, red))
    .save_to_png_bytes()
    .get_data() as Uint8Array
const walk = (...sprites: number[]): CharacterAnimation => ({
  id: 'walk-right',
  frames: sprites.map((spriteId) => ({ spriteId, duration: 200 })),
})

/** One person with a game of their own on disk: a figure of one picture, 10 × 20 px. */
class Person {
  readonly folder = GLib.Dir.make_tmp('drawings-XXXXXX')
  readonly store = new ProjectStore()
  readonly arriving: ProjectOp[] = []
  readonly notices: ProjectStoreNotice[] = []
  readonly control: CastController
  undo: UndoOffer['undo'] = () => {}
  other?: Person
  readonly session: ProjectSyncSession

  constructor(isGuest: boolean) {
    const data: SpriteSetData = {
      version: '1.0.0',
      id: 'dog',
      name: 'Dog',
      kind: 'character',
      image: { id: 'main', path: 'dog.png', type: 'image' },
      spriteWidth: 10,
      spriteHeight: 20,
      columns: 1,
      rows: 1,
      sprites: [{ id: 0, col: 0, row: 0 }],
      characterAnimations: [walk(0)],
    }
    GLib.mkdir_with_parents(`${this.folder}/spritesets`, 0o755)
    GLib.file_set_contents(this.image, png(10, 0))
    const path = `${this.folder}/spritesets/dog.json`
    const game = { id: 'game', name: 'Game', version: '1', maps: [], entityLibrary: [], spriteSets: [] as object[] }
    game.spriteSets.push({ id: 'dog', path: './spritesets/dog.json', type: 'spriteset' })
    const sheet = new SpriteSetResource(path, { inlineData: data })
    Object.assign(sheet, { data })
    const resource = {
      path: `${this.folder}/game-project.json`,
      data: game,
      spriteSets: new Map([['dog', sheet]]),
      maps: new Map(),
      getSpriteSet: async () => sheet,
    }
    this.store.setProject({
      projectPath: resource.path,
      scenes: [],
      teleports: [],
      resource,
    } as unknown as LoadedProject)
    this.store.on('notice', (notice) => this.notices.push(notice))
    let seq = 0
    this.session = {
      isGuest,
      pictureTurn: isGuest ? 'guest' : 'host',
      sendProjectOp: (build) => {
        const op = build({ peerId: isGuest ? 'guest' : 'host', seq: seq++ })
        if (!op.kind.startsWith('__project/file.')) this.other?.arriving.push(JSON.parse(JSON.stringify(op)))
      },
      sendSpriteSetAdd() {},
      sendMapCreate() {},
      sendSkinPicture() {},
      sendMapEdit() {},
      onProjectOpReceived: null,
      onSpriteSetAddReceived: null,
      onMapCreateReceived: null,
      onSkinPictureReceived: null,
    }
    this.control = new CastController(new Proxy({}, { get: () => () => 0 }) as CastView, this.store, {
      newThings: { reportPictureFailed() {} },
      things: {
        confirmEntityDelete() {},
        reportEntitiesDeleted() {},
        reportManyChanged() {},
        reportRenamed() {},
        reportPartRemoved() {},
        reportAnimationChange: (_change, _id, offer) => {
          this.undo = offer.undo
        },
      },
    })
  }

  get image(): string {
    return `${this.folder}/spritesets/dog.png`
  }

  get sheet(): SpriteSetData {
    return this.store.resource?.spriteSets.get('dog')?.data as SpriteSetData
  }

  /** The pictures of the walk, each as the red at the foot of its cell; what is on disk, not what is in memory. */
  get steps(): number[] {
    const { data, width, height } = pixelsOf((readPictureFile(this.image) as PictureFile).texture)
    const { spriteWidth, spriteHeight, rows, sprites, characterAnimations } = this.sheet
    expect([width, height]).toStrictEqual([spriteWidth, spriteHeight * rows])
    const frames = characterAnimations?.find(({ id }) => id === 'walk-right')?.frames ?? []
    return frames.map(({ spriteId }) => {
      const row = sprites.find(({ id }) => id === spriteId)?.row ?? Number.NaN
      return data[((row * spriteHeight + spriteHeight - 1) * width + (width >> 1)) * 4]
    })
  }

  async walkWith(pictures: NewPicture[], ...sprites: number[]): Promise<void> {
    this.control.editAnimation('dog', 'walk-right', walk(...sprites), pictures)
    await settled()
  }

  async receive(): Promise<void> {
    for (const op of this.arriving.splice(0)) this.session.onProjectOpReceived?.(op)
    await settled()
  }
}

const settled = () => new Promise<void>((done) => setTimeout(done, 50))

function together() {
  const [host, guest] = [new Person(false), new Person(true)]
  host.other = guest
  guest.other = host
  for (const person of [host, guest]) person.store.setCollabSession(person.session)
  return { host, guest }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('new pictures of a walk', async () => {
      await it('are on the sheet of the figure, and one Undo takes them back', async () => {
        const me = new Person(false)
        await me.walkWith(
          [
            { id: 1, png: png(10, 100) },
            { id: 2, png: png(15, 200) },
          ],
          0,
          1,
          2,
        )
        expect(me.steps).toStrictEqual([0, 100, 200])
        expect([me.sheet.sprites.length, me.sheet.spriteWidth, me.sheet.image?.path]).toStrictEqual([3, 16, 'dog.png'])
        me.undo()
        expect([me.steps, me.sheet.sprites.length]).toStrictEqual([[0], 1])
        await me.walkWith([{ id: 1, png: png(10, 50) }], 0, 1)
        expect(me.steps).toStrictEqual([0, 50])
      })

      await it('reach a friend, and go there too with Undo', async () => {
        const { host, guest } = together()
        await guest.walkWith([{ id: 1, png: png(14, 100) }], 0, 1)
        await host.receive()
        expect(host.steps).toStrictEqual([0, 100])
        guest.undo()
        await host.receive()
        expect([host.steps, host.sheet.sprites.length]).toStrictEqual([[0], 1])
        expect([...host.notices, ...guest.notices]).toStrictEqual([])
      })

      await it('reach a friend also when they are too large for one message', async () => {
        const { host, guest } = together()
        // Pixels without any order: a PNG of them stays as large as they are.
        const noisy = (seed: number) => {
          const picture = block(40, 200, 0)
          let next = seed
          const data = picture.data.map((value, at) => {
            next = (next * 1_103_515_245 + 12_345) % 2_147_483_648
            return at % 4 === 3 ? value : next >> 16
          })
          return textureOf({ ...picture, data })
            .save_to_png_bytes()
            .get_data() as Uint8Array
        }
        const pair = await createConnectedSessionPair()
        pair.host.events.on('op-received', ({ op }) => void host.arriving.push(op as ProjectOp))
        await guest.walkWith(
          [1, 2, 3, 4].map((id) => ({ id, png: noisy(id) })),
          ...[0, 1, 2, 3, 4],
        )
        const [op] = host.arriving.splice(0)
        expect(JSON.stringify(op).length > 64 * 1024).toBe(true)
        pair.joiner.sendOp(op)
        await settled()
        await host.receive()
        pair.close()
        expect(host.sheet).toStrictEqual(guest.sheet)
        const [a, b] = [host, guest].map(({ image }) => pixelsOf((readPictureFile(image) as PictureFile).texture))
        expect([a.width, a.data.every((value, at) => value === b.data[at])]).toStrictEqual([40, true])
      })

      await it('all stay when both add some in the same moment', async () => {
        const { host, guest } = together()
        await Promise.all([
          host.walkWith([{ id: 1, png: png(12, 100) }], 0, 1),
          guest.walkWith([{ id: 1, png: png(18, 200) }], 0, 1),
        ])
        await Promise.all([host.receive(), guest.receive()])
        expect(guest.sheet).toStrictEqual(host.sheet)
        expect(host.sheet.sprites.map(({ id }) => id)).toStrictEqual([0, 1, 2])
        const [a, b] = [host, guest].map(({ image }) => pixelsOf((readPictureFile(image) as PictureFile).texture))
        expect([...a.data]).toStrictEqual([...b.data])
        const reds = [0, 1, 2].map((row) => a.data[((row * 20 + 19) * a.width + (a.width >> 1)) * 4])
        // Each walk names its own picture; the sheet has both.
        expect(reds.toSorted()).toStrictEqual([0, 100, 200])
        expect(host.steps).toStrictEqual(guest.steps)
      })

      await it('of a friend never make a picture that fills the memory', async () => {
        for (const part of [{ spacing: 100_000 }, { margin: 100_000 }, { spriteWidth: 100_000 }]) {
          const { host, guest } = together()
          await guest.walkWith([{ id: 1, png: png(14, 100) }], 0, 1)
          const [op] = host.arriving as unknown as { payload: { data: object } }[]
          Object.assign(op.payload.data, part)
          await host.receive()
          const { width, height } = pixelsOf((readPictureFile(host.image) as PictureFile).texture)
          expect([width, height]).toStrictEqual([10, 20])
        }
      })

      await it('of a friend that are huge when they are opened stay closed', async () => {
        const { host, guest } = together()
        const small = [1, 2].map((id) => ({ id, png: png(14, 100) }))
        await guest.walkWith(small, 0, 1, 2)
        const [op] = host.arriving as unknown as { payload: { pictures: { imageBase64: string }[] } }[]
        const huge = textureOf(block(4096, 2100, 100))
          .save_to_png_bytes()
          .get_data() as Uint8Array
        for (const picture of op.payload.pictures) picture.imageBase64 = GLib.base64_encode(huge)
        await host.receive()
        expect(host.steps).toStrictEqual([0, 0, 0])
        expect(host.notices.map(({ kind }) => kind)).toStrictEqual(['files-left-out'])
      })

      await it('of a friend leave our picture as it was when the sheet cannot be stored', async () => {
        const { host, guest } = together()
        const old = readPictureFile(host.image) as PictureFile
        await guest.walkWith([{ id: 1, png: png(14, 100) }], 0, 1)
        const [op] = host.arriving as unknown as { payload: { data: object } }[]
        Object.assign(op.payload.data, { worldHeight: -1 })
        await host.receive()
        const now = readPictureFile(host.image) as PictureFile
        expect(host.sheet.sprites.length).toBe(1)
        expect([...pixelsOf(now.texture).data]).toStrictEqual([...pixelsOf(old.texture).data])
      })

      await it('of a friend that cannot be read leave the sheet whole, and are named', async () => {
        const { host, guest } = together()
        await guest.walkWith([{ id: 1, png: png(14, 100) }], 0, 1)
        const [op] = host.arriving as unknown as { payload: { pictures: { imageBase64: string }[] } }[]
        op.payload.pictures[0].imageBase64 = 'bm8gcGljdHVyZQ=='
        await host.receive()
        expect(host.steps[0]).toBe(0)
        expect(host.notices.map(({ kind }) => kind)).toStrictEqual(['files-left-out'])
      })
    })
  })
}
