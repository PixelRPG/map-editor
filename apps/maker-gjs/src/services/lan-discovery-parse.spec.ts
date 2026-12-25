import { describe, expect, it } from '@gjsify/unit'

import { parseFound } from './lan-discovery-parse.ts'

const bytes = (...entries: string[]) => entries.map((entry) => new TextEncoder().encode(entry))
const found = (over: { name?: unknown; host?: unknown; address?: unknown; port?: unknown; txt?: unknown } = {}) => {
  const at = { name: 'Forest', host: 'bob.local', address: '192.168.1.42', port: 8088, txt: [], ...over }
  return [2, 0, at.name, '_pixelrpg._tcp', 'local', at.host, 0, at.address, at.port, at.txt, 4]
}

export default async () => {
  await describe('parseFound', async () => {
    await it('reads a game with all it says', async () => {
      const txt = bytes('version=1', 'kind=edit', 'room=a3f2', 'host=Bob', 'project=Forest', 'peers=1/4')
      expect(parseFound(found({ txt }))).toStrictEqual({
        name: 'Forest',
        host: 'bob.local',
        address: '192.168.1.42',
        port: 8088,
        txt: { version: '1', kind: 'edit', room: 'a3f2', host: 'Bob', project: 'Forest', peers: '1/4' },
      })
    })

    await it('takes names as they are, whatever is in them', async () => {
      const name = 'Zoë\'s "Höhle"; <b>1</b> & \\032'
      const service = parseFound(found({ name, txt: bytes(`project=${name}`, 'host=a=b') }))
      expect(service?.name).toBe(name)
      expect(service?.txt.project).toBe(name)
      expect(service?.txt.host).toBe('a=b')
    })

    await it('leaves out what has no key, and survives bytes that are no text', async () => {
      const txt = [...bytes('valid=ok', 'no-equals', '=no-key'), new Uint8Array([0x6b, 0x3d, 0xff]), 'k2=text']
      expect(parseFound(found({ txt }))?.txt).toStrictEqual({ valid: 'ok', k: '\ufffd' })
    })

    await it('is nothing without a place to go to', async () => {
      expect(parseFound([])).toBeNull()
      expect(parseFound(found({ name: '' }))).toBeNull()
      expect(parseFound(found({ address: '' }))).toBeNull()
      expect(parseFound(found({ port: 0 }))).toBeNull()
      expect(parseFound(found({ port: 99999 }))).toBeNull()
      expect(parseFound(found({ port: '8088' }))).toBeNull()
    })
  })
}
