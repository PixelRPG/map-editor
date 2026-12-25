/** GJS only: the service is a GObject. */

import { describe, expect, it, on } from '@gjsify/unit'

import { CollabIdentityService } from './collab-identity.service.ts'

/** A new start of the app: a new peer id, the same person. */
function started(peerId: string, name: string): CollabIdentityService {
  const identity = new CollabIdentityService()
  identity.init(null)
  identity.setPeerId(peerId)
  identity.displayName = name
  return identity
}

export default async () => {
  await on('Gjs', async () => {
    await describe('the colour of somebody who chose none', async () => {
      await it('is the same when they come back', async () => {
        const starts = ['peer-a', 'peer-b', 'peer-c', 'peer-d'].map((id) => started(id, 'Frosch').colour)
        expect(new Set(starts).size).toBe(1)
      })

      await it('says so when a name changes it', async () => {
        const identity = started('peer-a', 'Frosch')
        const before = identity.colour
        let told = 0
        identity.connect('notify::colour', () => told++)
        identity.displayName = 'Rabbit'
        expect(identity.colour === before).toBe(false)
        expect(told).toBe(1)
      })
    })
  })
}
