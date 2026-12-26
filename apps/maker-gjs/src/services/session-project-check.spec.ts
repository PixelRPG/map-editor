import { describe, expect, it } from '@gjsify/unit'
import { PROJECT_CHECK_KIND, projectDigest } from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'
import { until } from '@pixelrpg/engine/until'

import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import type { ProjectStoreIo } from './project-store-persistence.ts'
import { type Rig, type Side, twoGames, wait } from './two-games.test-data.ts'

const IO = {
  writeText: () => true,
  pathInFolder: (folder: string, path: string) => folder + path,
  exists: () => true,
  readInFolder: () => null,
} as unknown as ProjectStoreIo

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
  const storeOf = (side: Side) => {
    const store = new ProjectStore(IO)
    store.setProject({ resource: side.resource } as unknown as LoadedProject)
    side.service.on('state-changed', () => store.setCollabSession(side.session))
    return store
  }
  const host = storeOf(rig.host)
  // The very first edit of the host is made before the guest has the copy.
  let hasEdited = false
  const first = rig.host.service.on('state-changed', () => {
    if (hasEdited || !rig.host.session) return
    hasEdited = true
    host.createItem('Rope')
  })
  await rig.join()
  first()
  const guest = storeOf(rig.guest)
  guest.setCollabSession(rig.guest.session)
  const digests = () => [rig.host, rig.guest].map(({ resource }) => projectDigest(resource?.data ?? {}))
  return { rig, host, guest, digests }
}

export default async () => {
  await describe('two games whose project is no longer the same', async () => {
    if (!DOM_AVAILABLE) return

    await it('is said to nobody while they are the same', async () => {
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

    await it('stay the same when two settings are changed in the same moment', async () => {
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

    await it('may lack an edit of the guest until the host has said it is there', async () => {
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

    for (const isSure of [true, false]) {
      const what = isSure
        ? 'once the host has everything that was made here'
        : 'never after a file, which nobody confirms'
      await it(`tells the guest ${what}`, async () => {
        const { rig, guest } = await together()
        let times = 0
        rig.guest.service.on('in-step', () => times++)
        if (!isSure) rig.guest.session?.sendSkinPicture({ path: 'ui/skin-1.png', imageBase64: 'AA==' })
        guest.createItem('Lamp')
        await wait(20)
        expect(times).toBe(0)
        await hostAsks(rig)
        expect(times).toBe(isSure ? 1 : 0)
        await rig.close()
      })
    }

    await it('is said on both sides', async () => {
      const { rig, guest } = await together()
      // Something no edit did: what the check is there for.
      const [theirs] = rig.guest.resource?.data.items ?? []
      theirs.name = 'Something else'
      guest.createItem('Net')
      await hostAsks(rig)
      expect([rig.host.differs, rig.guest.differs]).toStrictEqual([1, 1])
      await rig.close()
    })
  })
}
