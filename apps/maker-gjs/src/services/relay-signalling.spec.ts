import { describe, expect, it } from '@gjsify/unit'

import { defaultRelayUrl } from './relay-signalling.ts'

export default async () => {
  await describe('defaultRelayUrl', async () => {
    await it('reads PIXELRPG_RELAY_URL when set', async () => {
      const prev = process.env.PIXELRPG_RELAY_URL
      process.env.PIXELRPG_RELAY_URL = 'wss://custom.example/sig'
      try {
        expect(defaultRelayUrl()).toBe('wss://custom.example/sig')
      } finally {
        if (prev === undefined) delete process.env.PIXELRPG_RELAY_URL
        else process.env.PIXELRPG_RELAY_URL = prev
      }
    })

    await it('falls back to the hosted endpoint when env is unset', async () => {
      const prev = process.env.PIXELRPG_RELAY_URL
      delete process.env.PIXELRPG_RELAY_URL
      try {
        expect(defaultRelayUrl()).toMatch(/^wss?:\/\//)
      } finally {
        if (prev !== undefined) process.env.PIXELRPG_RELAY_URL = prev
      }
    })
  })
}
