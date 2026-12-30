import { describe, expect, it } from '@gjsify/unit'
import {
  askWhereGameIs,
  type DeviceLine,
  doorOverSocket,
  readDoorSign,
  hostDevices,
  type JoinError,
  joinDevice,
} from '@pixelrpg/engine/line'
import { until } from '@pixelrpg/engine/until'

import { say } from './ask.fixture.ts'
import { BrowserDoor } from './browser-door.ts'
import { cameraSquare } from './camera-square.ts'
import { pageSocket } from './page-socket.fixture.ts'
import { servedFile } from './served-file.ts'

const HERE = '127.0.0.1'
const PAGE = new Map([['index.html', servedFile('index.html', new TextEncoder().encode('the page'))]])
const GAME = {
  projectFile: 'game.json',
  files: new Map([['game.json', servedFile('game.json', new Uint8Array([123, 125]))]]),
}

const doorHere = (address: string | null = HERE) =>
  new BrowserDoor({ readPage: () => PAGE, findAddress: () => address, ports: [0], lastFilesMs: 50 })

/** Whether anybody answers there. */
async function isServed(address: string): Promise<boolean> {
  const words = `GET / HTTP/1.1\r\nHost: ${address}\r\nConnection: close\r\n\r\n`
  const answer = await say(words, Number(address.split(':')[1])).catch(() => null)
  return answer?.status === 200
}

const addressOf = (door: BrowserDoor): string => ('address' in door.way ? door.way.address : '')

const doorTo = (address: string) => doorOverSocket(`ws://${address}/a-line`, pageSocket(`http://${address}`))

export default async () => {
  await describe('the door for a browser', async () => {
    await it('has an address while it is open, and nobody answers there before and after', async () => {
      const door = doorHere()
      expect('lacks' in door.way).toBe(true)
      const room = await hostDevices({ session: 'play', door: door.open, onDevice: () => {} })
      const address = addressOf(door)
      expect(await isServed(address)).toBe(true)
      room.close()
      expect(addressOf(door)).toBe('')
      expect(await isServed(address)).toBe(false)
    })

    await it('has a square with the address and the code, and none without an address', async () => {
      const door = doorHere()
      expect(door.wayWith('k7m2x9pq')).toStrictEqual(door.way)
      const room = await hostDevices({ session: 'play', door: door.open, onDevice: () => {} })
      const address = addressOf(door)
      expect(door.wayWith('k7m2x9pq')).toStrictEqual({ address, square: cameraSquare(`HTTP://${address}/K7M2X9PQ`) })
      room.close()
    })

    await it('has the address of before when it is opened again, or a page that is still open would not find it', async () => {
      const door = doorHere()
      const open = () => hostDevices({ session: 'play', door: door.open, onDevice: () => {} })
      const first = await open()
      const address = addressOf(door)
      first.close()
      const second = await open()
      expect(addressOf(door)).toBe(address)
      second.close()
    })

    await it('says when this device is in no home network', async () => {
      const door = doorHere(null)
      let isOpen = true
      await hostDevices({ session: 'play', door: door.open, onDevice: () => {} }).catch(() => {
        isOpen = false
      })
      expect(isOpen).toBe(false)
      expect(JSON.stringify(door.way)).toBe('{"lacks":"no-home"}')
    })

    await it('asks about whoever has the code, gives them the game, and stays for them when nobody new may come', async () => {
      const door = doorHere()
      const asked: (string | null)[] = []
      const room = await hostDevices({
        session: 'play',
        door: door.open,
        onKnock: (knock) => {
          if (knock) asked.push(knock.name)
          knock?.answer(true)
        },
        onDevice: (line) => door.give(line, async () => GAME),
      })
      const address = addressOf(door)
      const guest = await joinDevice(room.code, { session: 'play', name: 'Ida', door: doorTo(address) })
      expect(asked.join()).toBe('Ida')
      const at = await askWhereGameIs(guest)
      const get = () =>
        say(`GET ${at} HTTP/1.1\r\nHost: ${address}\r\nConnection: close\r\n\r\n`, Number(address.split(':')[1]))
      expect((await get()).body).toBe('{}')
      room.close()
      expect(await isServed(address)).toBe(true)
      expect((await get()).body).toBe('{}')
      await guest.leave()
      await until(() => addressOf(door) === '')
      expect(addressOf(door)).toBe('')
      expect(await isServed(address)).toBe(false)
    })

    await it('gives nothing more of a game that was taken back, and the next one to whoever asks then', async () => {
      const door = doorHere()
      const onDevice = (line: DeviceLine) => door.give(line, async () => GAME)
      const room = await hostDevices({ session: 'play', guests: 2, door: door.open, onDevice })
      const address = addressOf(door)
      const statusOf = async (path: string | null) => {
        const words = `GET ${path} HTTP/1.1\r\nHost: ${address}\r\nConnection: close\r\n\r\n`
        return (await say(words, Number(address.split(':')[1]))).status
      }
      const whereIsIt = async () => {
        const guest = await joinDevice(room.code, { session: 'play', door: doorTo(address) })
        return { guest, at: await askWhereGameIs(guest) }
      }
      const first = await whereIsIt()
      door.takeBack()
      // A page that has not heard of it yet does not end in an error.
      expect(await statusOf(first.at)).toBe(200)
      const second = await whereIsIt()
      // Twice as long as they are still given here.
      await new Promise((done) => setTimeout(done, 100))
      expect([await statusOf(first.at), await statusOf(second.at)]).toStrictEqual([404, 200])
      expect(first.guest.isOpen).toBe(true)
      room.close()
      await Promise.all([first, second].map(({ guest }) => guest.leave()))
    })

    await it('says who plays and what to whoever has the code', async () => {
      const door = doorHere()
      door.tells(() => ({ who: 'Mia', game: 'Harvest' }))
      const room = await hostDevices({ session: 'play', guests: 2, door: door.open, onDevice: () => {} })
      const address = addressOf(door)
      const read = (code: string) => readDoorSign(`ws://${address}/a-line`, code, pageSocket(`http://${address}`))
      expect(await read(room.code)).toStrictEqual({ who: 'Mia', game: 'Harvest' })
      expect(await read('abcdefgh')).toBe(null)
      // Nobody has said what they are called.
      door.tells(() => ({ who: '', game: 'Harvest' }))
      expect(await read(room.code)).toBe(null)
      room.close()
      expect(await read(room.code)).toBe(null)
    })

    await it('lets nobody in with another code, or with the right one once it is closed', async () => {
      const door = doorHere()
      const room = await hostDevices({ session: 'play', guests: 2, door: door.open, onDevice: () => {} })
      const address = addressOf(door)
      const problemOf = (code: string) =>
        joinDevice(code, { session: 'play', door: doorTo(address) }).then(
          () => 'in',
          (error: JoinError) => error.problem,
        )
      expect(await problemOf('abcdefgh')).toBe('not-found')
      const inside = await joinDevice(room.code, { session: 'play', door: doorTo(address) })
      room.close()
      expect(await problemOf(room.code)).toBe('not-found')
      await inside.leave()
    })
  })
}
