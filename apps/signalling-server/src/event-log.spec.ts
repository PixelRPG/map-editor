import { describe, expect, it } from '@gjsify/unit'

import { formatEvent } from './event-log.ts'

export default async () => {
  await describe('the log of the relay', async () => {
    await it('tells rooms apart without telling their codes', async () => {
      const line = (roomId: string) => formatEvent({ kind: 'joined', roomId, role: 'host' })
      expect(line('abcd2345')).toMatch(/^joined #[0-9a-f]{8} as host$/)
      expect(line('abcd2345')).toBe(line('abcd2345'))
      expect(line('abcd2345') === line('abcd2346')).toBe(false)
    })
  })
}
