import {
  bytesToBase64,
  createFilePartOp,
  createFileWantedOp,
  createSoundsSetOp,
  createTitleSetOp,
  FILE_PART_KIND,
  type FilePartOp,
  type GameProjectData,
  type GameProjectResource,
  type ProjectOp,
  type SoundEntry,
} from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'
import type { ProjectSyncSession } from './project-store-broadcast.ts'
import type { ProjectStoreIo } from './project-store-persistence.ts'
import { SharedFiles } from './shared-files.ts'

const OGG = Uint8Array.of(0x4f, 0x67, 0x67, 0x53, 0, 2)
const sound = (path: string) => ({ id: path, name: path, kind: 'sfx', path }) as SoundEntry
const titleWith = (path: string) => ({ image: { id: 'p', type: 'image' as const, path } })
const from = { peerId: 'friend', seq: 0 }

/** A host whose game names `named`, with `lying` in its folder. */
function sharing(named: SoundEntry[], lying: string[]) {
  const folder = new Map<string, Uint8Array>(lying.map((path) => [path, OGG]))
  const data = { spriteSets: [], sounds: named } as unknown as GameProjectData
  const sent: { op: ProjectOp; to?: string }[] = []
  const done: { arrived: readonly string[]; leftOut: readonly string[] }[] = []
  const io = {
    exists: (path: string) => folder.has(path.slice('/game/'.length)),
    readInFolder: (_folder: string, path: string) => folder.get(path) ?? null,
    addInFolder: (_folder: string, path: string, bytes: Uint8Array) => !!folder.set(path, bytes),
  } as unknown as ProjectStoreIo
  const session = {
    isGuest: false,
    sendProjectOp: (build: (ctx: { peerId: string; seq: number }) => ProjectOp, to?: string) =>
      void sent.push({ op: build({ peerId: 'me', seq: sent.length }), to }),
  } as unknown as ProjectSyncSession
  const files = new SharedFiles({
    io: () => io,
    resource: () =>
      ({ path: '/game/game-project.json', data, spriteSets: new Map() }) as unknown as GameProjectResource,
    session: () => session,
    done: (result) => void done.push(result),
  })
  files.open()
  const answers = () => sent.filter(({ op }) => op.kind === FILE_PART_KIND) as { op: FilePartOp; to?: string }[]
  return { files, data, sent, done, answers }
}

export default async () => {
  await describe('the files friends give each other', async () => {
    await it('are given when the game named them here, and not because a friend names them', async () => {
      const { files, data, answers } = sharing([sound('sounds/ours.ogg')], ['sounds/ours.ogg', 'sounds/secret.ogg'])
      data.sounds?.push(sound('sounds/secret.ogg'))
      files.give(createFileWantedOp({ ...from, path: 'sounds/ours.ogg', from: 0 }), 'tom')
      files.give(createFileWantedOp({ ...from, path: 'sounds/secret.ogg', from: 0 }), 'tom')
      expect(answers().map(({ op, to }) => [op.payload.path, op.payload.size, to])).toStrictEqual([
        ['sounds/ours.ogg', OGG.length, 'tom'],
        ['sounds/secret.ogg', 0, 'tom'],
      ])
      files.own('sounds/secret.ogg')
      files.give(createFileWantedOp({ ...from, path: 'sounds/secret.ogg', from: 0 }), 'tom')
      expect(answers()[2].op.payload.size).toBe(OGG.length)
    })

    await it('are left out of an edit of a friend that names one lying here', async () => {
      const { files } = sharing([], ['sounds/secret.ogg', 'title/secret.png'])
      const sounds = [sound('sounds/secret.ogg'), sound('sounds/new.ogg')]
      const taken = files.theirSoundsSet(createSoundsSetOp({ ...from, sounds }))
      expect(taken.payload.sounds.map(({ path }) => path)).toStrictEqual(['sounds/new.ogg'])
      const title = files.theirValue(createTitleSetOp({ ...from, title: titleWith('title/secret.png'), before: null }))
      expect('title' in title.payload && title.payload.title?.image).toBeUndefined()
    })

    await it('come on the line of the friend who told of them, and can be given on', async () => {
      const path = 'sounds/dog.ogg'
      const { files, sent, done, answers } = sharing([sound(path)], [])
      files.restart()
      files.want([path], 'tom')
      expect(sent.map(({ to }) => to)).toStrictEqual(['tom'])
      // Anna asks for it while it is still on its way.
      files.give(createFileWantedOp({ ...from, path, from: 0 }), 'anna')
      expect(answers()).toStrictEqual([])
      const part = createFilePartOp({ ...from, path, from: 0, size: OGG.length, base64: bytesToBase64(OGG) })
      files.take(part, 'anna')
      expect(done).toStrictEqual([])
      files.take(part, 'tom')
      expect(done).toStrictEqual([{ arrived: [path], leftOut: [] }])
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(answers().map(({ op, to }) => [op.payload.size, to])).toStrictEqual([[OGG.length, 'anna']])
    })
  })
}
