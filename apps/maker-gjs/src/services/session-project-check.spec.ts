import { describe, expect, it } from '@gjsify/unit'
import { createMapRemoveOp, FILE_WANTED_KIND, PROJECT_CHECK_KIND, projectDigest } from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'
import { until } from '@pixelrpg/engine/until'

import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import type { ProjectStoreIo } from './project-store-persistence.ts'
import { type Rig, type Side, twoGames, wait } from './two-games.test-data.ts'

/** A disk of its own; files of the game stand in it below their path in the folder. */
function disk() {
  const files = new Map<string, Uint8Array>()
  const inFolder = (path: string) => /(?:sounds|spritesets|ui)\/.*$/.exec(path)?.[0] ?? path
  const io = {
    writeText: () => true,
    writeBinary: (path: string, bytes: Uint8Array) => !!files.set(inFolder(path), bytes),
    pathInFolder: (folder: string, path: string) => folder + path,
    exists: (path: string) => files.has(inFolder(path)),
    readInFolder: (_: string, path: string) => files.get(path) ?? null,
    addInFolder: (_: string, path: string, bytes: Uint8Array) => !!files.set(path, bytes),
  } as unknown as ProjectStoreIo
  return { files, io }
}

const oggOf = (size: number) => new TextEncoder().encode('OggS'.padEnd(size, 'a tune '))

/** Brings in a sound of 300 KB, more than one answer holds; the path of its file. */
function bringDog(store: ProjectStore): string {
  const id = store.addSound('sfx', 'Dog.ogg', oggOf(300_000))
  return store.sounds().find((sound) => sound.id === id)?.path ?? ''
}

/** Until the host has asked whether the two games are the same, which it does once it was quiet for 3 s. */
async function hostAsks({ guest }: Rig): Promise<void> {
  let isAsked = false
  guest.session?.peer.events.on('op-received', ({ op }) => {
    if ((op as { kind?: string }).kind === PROJECT_CHECK_KIND) isAsked = true
  })
  await until(() => isAsked)
  await wait(20)
}

/** Two people in one session, each with a real store over their project. */
async function together() {
  const rig = await twoGames()
  const disks = { host: disk(), guest: disk() }
  const storeOf = (side: Side, { io }: ReturnType<typeof disk>) => {
    const store = new ProjectStore(io)
    store.setProject({ resource: side.resource } as unknown as LoadedProject)
    side.service.on('state-changed', () => store.setCollabSession(side.session))
    return store
  }
  const host = storeOf(rig.host, disks.host)
  // The very first edit of the host is made before the guest has the copy.
  let hasEdited = false
  const first = rig.host.service.on('state-changed', () => {
    if (hasEdited || !rig.host.session) return
    hasEdited = true
    host.createItem('Rope')
  })
  await rig.join()
  first()
  const guest = storeOf(rig.guest, disks.guest)
  guest.setCollabSession(rig.guest.session)
  const digests = () => [rig.host, rig.guest].map(({ resource }) => projectDigest(resource?.data ?? {}))
  return { rig, host, guest, digests, disks }
}

export default async () => {
  await describe('two games whose project is no longer the same', async () => {
    if (!DOM_AVAILABLE) return
    // Most wait for the host to be quiet for three seconds, so they do it side by side.
    const cases = new Map<string, Promise<void>>()
    const start = (name: string, run: () => Promise<void>) => {
      const done = run()
      done.catch(() => {})
      cases.set(name, done)
    }

    start('is said to nobody while they are the same', async () => {
      const { rig, guest, digests } = await together()
      guest.createItem('Lamp')
      await wait(20)
      const names = guest.items().map(({ name }) => (typeof name === 'string' ? name : name.en))
      expect(names.slice(-2)).toStrictEqual(['Rope', 'Lamp'])
      expect(digests()[0]).toBe(digests()[1])
      await hostAsks(rig)
      expect([rig.host.differs, rig.guest.differs]).toStrictEqual([0, 0])
      await rig.close()
    })

    start('stay the same when two settings are changed in the same moment', async () => {
      const { rig, host, guest, digests } = await together()
      host.renameProject('Forest')
      guest.editProjectProperties({ author: 'Mia' })
      host.setGameSystemEnabled('tasks', true)
      guest.setGameSystemEnabled('swimming', true)
      guest.setUi({ section: 'skin', value: { base: 'night' } })
      host.setUi({ section: 'skin', value: { base: 'plain', tint: '#ff0000' } })
      await wait(20)
      for (const { resource } of [rig.host, rig.guest]) {
        const { name, properties, gameSystems, ui } = resource?.data ?? {}
        expect([name, properties?.author, gameSystems?.tasks, gameSystems?.swimming, ui?.skin]).toStrictEqual([
          'Forest',
          'Mia',
          { enabled: true },
          { enabled: true },
          { base: 'night', tint: '#ff0000' },
        ])
      }
      expect(digests()[0]).toBe(digests()[1])
      await rig.close()
    })

    start('may lack an edit of the guest until the host has said it is there', async () => {
      for (const hasTime of [false, true]) {
        const { rig, guest } = await together()
        if (!hasTime) for (const line of rig.host.pc.channels) line.send = () => {}
        guest.createItem('Lamp')
        if (hasTime) await hostAsks(rig)
        for (const line of [...rig.host.pc.channels]) line.close()
        await wait(30)
        expect(rig.guest.ends.map(({ undelivered }) => undelivered)).toStrictEqual([hasTime ? undefined : true])
        await rig.close()
      }
    })

    start('tells the guest once the host has everything that was made here', async () => {
      const { rig, guest } = await together()
      let times = 0
      rig.guest.service.on('in-step', () => times++)
      guest.createItem('Lamp')
      await wait(20)
      expect(times).toBe(0)
      await hostAsks(rig)
      expect(times).toBe(1)
      await rig.close()
    })

    start('tells the guest so after a new map, a picture and a sound as well', async () => {
      const { rig, guest, disks } = await together()
      let times = 0
      rig.guest.service.on('in-step', () => times++)
      const { session } = rig.guest
      session?.sendSkinPicture({ path: 'ui/skin-1.png', imageBase64: 'AA==' })
      const path = bringDog(guest)
      session?.sendProjectOp((by) => createMapRemoveOp({ ...by, mapId: 'nowhere' }))
      await hostAsks(rig)
      expect([times, disks.host.files.get(path)?.length]).toStrictEqual([1, 300_000])
      await rig.close()
    })

    start('does not tell the guest so while the host still fetches a sound', async () => {
      const { rig, guest } = await together()
      let times = 0
      rig.guest.service.on('in-step', () => times++)
      const { session } = rig.host
      const send = session?.sendProjectOp.bind(session)
      // The question for the file is lost, so it never comes.
      if (session && send)
        session.sendProjectOp = (build, to) => {
          if (build({ peerId: '', seq: 0 }).kind !== FILE_WANTED_KIND) send(build, to)
        }
      guest.addSound('sfx', 'Dog.ogg', oggOf(300))
      // The host asks after 3 s of quiet.
      await wait(3_600)
      expect(times).toBe(0)
      await rig.close()
    })

    start('does not tell a guest so after a picture when an older host says nothing of it', async () => {
      const { rig, guest } = await together()
      let times = 0
      rig.guest.service.on('in-step', () => times++)
      for (const line of rig.host.pc.channels) {
        const send = line.send.bind(line)
        line.send = (data) => send(typeof data === 'string' ? data.replace(/"wholes":\d+/, '"other":0') : data)
      }
      rig.guest.session?.sendSkinPicture({ path: 'ui/skin-1.png', imageBase64: 'AA==' })
      guest.createItem('Lamp')
      await hostAsks(rig)
      expect(times).toBe(0)
      await rig.close()
    })

    start('has the sound of a guest who brings it and leaves in the same moment', async () => {
      const { rig, guest, disks } = await together()
      const path = bringDog(guest)
      const left = rig.guest.service.leaveSession()
      expect(rig.guest.service.getState().kind).toBe('idle')
      await left
      await until(() => rig.host.ends.length > 0)
      expect(disks.host.files.get(path)?.length).toBe(300_000)
      expect(rig.guest.ends.map(({ undelivered }) => undelivered)).toStrictEqual([undefined])
      await rig.close()
    })

    start('has it also when the line is so slow that it takes longer than three seconds', async () => {
      const { rig, guest, disks } = await together()
      rig.slow(() => 800)
      const path = bringDog(guest)
      void rig.guest.service.leaveSession()
      await until(() => rig.host.ends.length > 0)
      expect(disks.host.files.get(path)?.length).toBe(300_000)
      await rig.close()
    })

    start('takes over a sound of an old name when both have that same file', async () => {
      for (const isSame of [true, false]) {
        const { rig, host, guest, disks } = await together()
        const path = 'sounds/dog.ogg'
        disks.guest.files.set(path, oggOf(300))
        disks.host.files.set(path, oggOf(isSame ? 300 : 299))
        guest.setSounds([{ id: 'dog', name: 'Dog', kind: 'sfx', path }])
        await wait(30)
        expect(host.sounds().map((sound) => sound.path)).toStrictEqual(isSame ? [path] : [])
        await rig.close()
      }
    })

    start('is said on both sides', async () => {
      const { rig, guest } = await together()
      // Something no edit did: what the check is there for.
      const [theirs] = rig.guest.resource?.data.items ?? []
      theirs.name = 'Something else'
      guest.createItem('Net')
      await hostAsks(rig)
      expect([rig.host.differs, rig.guest.differs]).toStrictEqual([1, 1])
      await rig.close()
    })

    for (const [name, done] of cases) await it(name, () => done, 20_000)
  })
}
