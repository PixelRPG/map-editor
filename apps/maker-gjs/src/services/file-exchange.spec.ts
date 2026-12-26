import { describe, expect, it } from '@gjsify/unit'
import {
  bytesToBase64,
  FILE_PART_BYTES,
  FILE_PART_KIND,
  FILE_PARTS_PER_ANSWER,
  FILE_WANTED_KIND,
  type FilePartOp,
  MAX_FILE_BYTES,
  type ProjectFileKind,
  type ProjectOp,
} from '@pixelrpg/engine'

import { FileExchange } from './file-exchange.ts'

/** `size` bytes that start like an Ogg file, all of them different from their neighbours. */
function ogg(size: number, seed = 0): Uint8Array {
  const bytes = Uint8Array.from({ length: size }, (_, i) => (i * 31 + seed) & 255)
  bytes.set([0x4f, 0x67, 0x67, 0x53])
  return bytes
}

/** One computer: its files, what its game names, and what it was told. */
class Computer {
  readonly files = new Map<string, Uint8Array>()
  readonly named = new Map<string, ProjectFileKind>()
  readonly results: Array<{ arrived: readonly string[]; leftOut: readonly string[] }> = []
  readonly reads: string[] = []
  readonly sent: ProjectOp[] = []
  /** Who this computer gets files from, when it gives them to somebody else. */
  source: FileExchange | null = null
  readonly exchange = new FileExchange({
    send: (build) => void this.sent.push(JSON.parse(JSON.stringify(build({ peerId: 'p', seq: 0 })))),
    named: () => this.named,
    has: (path) => this.files.has(path),
    read: (path) => {
      this.reads.push(path)
      return this.files.get(path) ?? null
    },
    store: (path, bytes) => !!this.files.set(path, bytes),
    awaited: (path) => this.source?.awaited(path) ?? null,
    done: (result) => this.results.push(result),
  })

  names(...paths: string[]): this {
    for (const path of paths) this.named.set(path, path.endsWith('.txt') ? 'text' : 'sound')
    return this
  }

  receive(op: ProjectOp): void {
    if (op.kind === FILE_WANTED_KIND) this.exchange.give(op)
    if (op.kind === FILE_PART_KIND) this.exchange.take(op)
  }
}

/** Carry what the two say to each other, until both are silent or `stop` says so. */
function talk(a: Computer, b: Computer, stop: () => boolean = () => false): void {
  while (a.sent.length + b.sent.length > 0 && !stop()) {
    const fromA = a.sent.shift()
    if (fromA) b.receive(fromA)
    const fromB = b.sent.shift()
    if (fromB) a.receive(fromB)
  }
}

export default async () => {
  await describe('the files of a shared game', async () => {
    await it('arrive byte for byte, whatever their length', async () => {
      const answer = FILE_PART_BYTES * FILE_PARTS_PER_ANSWER
      for (const size of [4, FILE_PART_BYTES, FILE_PART_BYTES + 1, answer, answer + 1, answer * 2 + 77]) {
        const host = new Computer().names('sounds/dog.ogg')
        const guest = new Computer().names('sounds/dog.ogg')
        host.files.set('sounds/dog.ogg', ogg(size))
        guest.exchange.want(guest.named.keys())
        talk(guest, host)
        expect(guest.files.get('sounds/dog.ogg')).toStrictEqual(ogg(size))
        expect(guest.results).toStrictEqual([{ arrived: ['sounds/dog.ogg'], leftOut: [] }])
      }
    })

    await it('go on to a third one who asks while they are still on their way to the host', async () => {
      const dog = 'sounds/dog.ogg'
      for (const isThere of [true, false]) {
        const [tom, host, eva] = [new Computer(), new Computer(), new Computer()].map((one) => one.names(dog))
        const fromTom = new Computer().names(dog)
        host.source = fromTom.exchange
        if (isThere) tom.files.set(dog, ogg(50))
        fromTom.exchange.want([dog])
        eva.exchange.want([dog])
        talk(eva, host)
        expect(eva.results).toStrictEqual([])
        if (isThere) {
          talk(fromTom, tom)
          host.files.set(dog, fromTom.files.get(dog) as Uint8Array)
        } else fromTom.exchange.close()
        await Promise.resolve()
        talk(eva, host)
        expect(eva.results).toStrictEqual([isThere ? { arrived: [dog], leftOut: [] } : { arrived: [], leftOut: [dog] }])
      }
    })

    await it('come one after the other, a few parts per question', async () => {
      const host = new Computer().names('a.ogg', 'b.ogg')
      const guest = new Computer().names('a.ogg', 'b.ogg')
      for (const path of ['a.ogg', 'b.ogg']) host.files.set(path, ogg(FILE_PART_BYTES * 40))
      guest.exchange.want(guest.named.keys())
      expect(guest.sent).toHaveLength(1)
      host.receive(guest.sent[0])
      expect(host.sent).toHaveLength(FILE_PARTS_PER_ANSWER)
      expect(JSON.stringify(host.sent[0]).length < 64 * 1024).toBe(true)
      talk(guest, host)
      expect(guest.files.size).toBe(2)
      expect(guest.results).toHaveLength(1)
    })

    await it('are not asked for when they are here, or when the game names none', async () => {
      const guest = new Computer().names('a.ogg')
      guest.files.set('a.ogg', ogg(9))
      guest.exchange.want(['a.ogg', 'not-named.ogg'])
      new Computer().exchange.want([])
      expect(guest.sent).toHaveLength(0)
      expect(guest.results).toHaveLength(0)
    })

    await it('that cannot be used are left out and named, the others come', async () => {
      const paths = ['a.ogg', 'text.ogg', 'huge.ogg', 'gone.ogg', 'run.sh', 'z.ogg']
      const host = new Computer().names(...paths)
      const guest = new Computer().names(...paths)
      host.files.set('a.ogg', ogg(9)).set('z.ogg', ogg(9))
      host.files.set('text.ogg', new TextEncoder().encode('only text'))
      host.files.set('huge.ogg', ogg(MAX_FILE_BYTES.sound + 1))
      host.files.set('run.sh', ogg(9))
      guest.exchange.want(guest.named.keys())
      talk(guest, host)
      expect([...guest.files.keys()]).toStrictEqual(['a.ogg', 'z.ogg'])
      expect(guest.results).toStrictEqual([
        { arrived: ['a.ogg', 'z.ogg'], leftOut: ['run.sh', 'text.ogg', 'huge.ogg', 'gone.ogg'] },
      ])
    })
  })

  await describe('somebody who asks for more than the game names', async () => {
    await it('gets nothing, and nothing is read', async () => {
      const host = new Computer().names('a.ogg')
      for (const path of ['../../.ssh/id_rsa', '/etc/passwd', 'notes.txt', 'b.ogg']) host.files.set(path, ogg(9))
      const questions: unknown[] = ['../../.ssh/id_rsa', '/etc/passwd', 'notes.txt', 'b.ogg'].map((path) => ({
        path,
        from: 0,
      }))
      questions.push(null, {}, { path: 7, from: 0 }, { path: 'a.ogg', from: -1 }, { path: 'a.ogg', from: 'x' })
      for (const payload of questions) host.receive({ kind: FILE_WANTED_KIND, payload } as ProjectOp)
      expect(host.reads).toStrictEqual([])
      expect(host.sent.every((op) => !('base64' in op.payload))).toBe(true)
    })
  })

  await describe('somebody who sends what was not asked for', async () => {
    const part = (payload: Partial<FilePartOp['payload']>) =>
      ({
        kind: FILE_PART_KIND,
        payload: { path: 'a.ogg', from: 0, size: 9, base64: bytesToBase64(ogg(9)), ...payload },
      }) as FilePartOp

    await it('leaves nothing behind', async () => {
      const guest = new Computer().names('a.ogg', 'b.ogg')
      guest.receive(part({}))
      guest.exchange.want(['a.ogg'])
      guest.receive(part({ path: 'b.ogg' }))
      guest.receive(part({ path: '../b.ogg' }))
      guest.receive(part({ from: 3 }))
      guest.receive({ kind: FILE_PART_KIND, payload: null } as unknown as FilePartOp)
      expect(guest.files.size).toBe(0)
      expect(guest.results).toHaveLength(0)
      guest.receive(part({}))
      expect([...guest.files.keys()]).toStrictEqual(['a.ogg'])
    })

    await it('is not listened to any more once a file is wrong', async () => {
      const tooLong = bytesToBase64(ogg(10))
      const wrong: Array<Partial<FilePartOp['payload']>> = [
        { size: MAX_FILE_BYTES.sound + 1 },
        { size: 1e300 },
        { size: undefined as unknown as number },
        { base64: tooLong },
        { base64: '' },
        { base64: '***' },
        { base64: 'A'.repeat(1 << 20) },
      ]
      for (const payload of wrong) {
        const guest = new Computer().names('a.ogg')
        guest.exchange.want(['a.ogg'])
        guest.receive(part(payload))
        expect(guest.results).toStrictEqual([{ arrived: [], leftOut: ['a.ogg'] }])
        guest.receive(part({}))
        expect(guest.files.size).toBe(0)
      }
    })

    await it('cannot fill the disk with many files', async () => {
      const paths = Array.from({ length: 8 }, (_, i) => `${i}.ogg`)
      const host = new Computer().names(...paths)
      const guest = new Computer().names(...paths)
      for (const path of paths) host.files.set(path, ogg(MAX_FILE_BYTES.sound))
      guest.exchange.want(paths)
      talk(guest, host)
      expect(guest.files.size).toBe(6)
      expect(guest.results[0].leftOut).toStrictEqual(['6.ogg', '7.ogg'])
    })
  })

  await describe('a sound taken out of the game while it is on its way', async () => {
    await it('is not stored, not missed, and comes when it is put back', async () => {
      const host = new Computer().names('a.ogg', 'b.ogg')
      const guest = new Computer().names('a.ogg', 'b.ogg')
      host.files.set('a.ogg', ogg(FILE_PART_BYTES * 40)).set('b.ogg', ogg(9))
      guest.exchange.want(guest.named.keys())
      talk(guest, host, () => host.reads.length > 0 && host.sent.length < 8)
      host.named.delete('a.ogg')
      guest.named.delete('a.ogg')
      talk(guest, host)
      expect([...guest.files.keys()]).toStrictEqual(['b.ogg'])
      expect(guest.results).toStrictEqual([{ arrived: ['b.ogg'], leftOut: [] }])

      host.names('a.ogg')
      guest.names('a.ogg').exchange.want(['a.ogg'])
      talk(guest, host)
      expect(guest.files.get('a.ogg')).toStrictEqual(host.files.get('a.ogg') as Uint8Array)
    })
  })
}
