import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'
import type { TextWire } from '@pixelrpg/engine/line'
import { until } from '@pixelrpg/engine/until'

import { say } from './ask.fixture.ts'
import { HomeServer, LINE_PATH } from './home-server.ts'
import { servedFile } from './served-file.ts'

const HERE = '127.0.0.1'
const bytesOf = (text: string) => new TextEncoder().encode(text)
const PAGE = new Map([
  ['index.html', servedFile('index.html', bytesOf('<p>the page</p>'))],
  ['main.js', servedFile('main.js.gz', bytesOf('packed'))],
])
const HELLO = 'GET / HTTP/1.1\r\n'
/** The mask of nothing: a client has to have one, and it may be this. */
const NO_MASK = [0, 0, 0, 0]

interface There {
  readonly server: HomeServer
  readonly wires: { wire: TextWire; from: string }[]
  /** A request as a browser says it. */
  ask(path: string, head?: Record<string, string>, first?: string): ReturnType<typeof say>
}

async function withServer(use: (there: There) => Promise<void>, mostRequests?: number): Promise<void> {
  const wires: There['wires'] = []
  const onWire = (wire: TextWire, from: string) => wires.push({ wire, from })
  const server = HomeServer.open({ address: HERE, ports: [0], page: PAGE, onWire, mostRequests })
  try {
    await use({
      server,
      wires,
      ask: (path, head = {}, method = 'GET') => {
        const all = Object.entries({ Host: server.address, Connection: 'close', ...head })
        return say(
          `${method} ${path} HTTP/1.1\r\n${all.map((one) => `${one.join(': ')}\r\n`).join('')}\r\n`,
          server.port,
        )
      },
    })
  } finally {
    server.close()
  }
}

/** The head with which a browser asks for a socket. */
const socketHead = (origin: string) => ({
  Connection: 'Upgrade',
  Upgrade: 'websocket',
  Origin: origin,
  'Sec-WebSocket-Version': '13',
  'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
})

/** The request for a socket and one frame behind it, which says it is `length` long. */
function socketWords(server: HomeServer, text: string, length = bytesOf(text).length): Uint8Array {
  const head = Object.entries({ Host: server.address, ...socketHead(`http://${server.address}`) })
  const request = `GET ${LINE_PATH} HTTP/1.1\r\n${head.map((one) => `${one.join(': ')}\r\n`).join('')}\r\n`
  const size =
    length < 126 ? [0x80 | length] : [0xff, 0, 0, 0, 0, ...[24, 16, 8, 0].map((by) => (length >>> by) & 0xff)]
  return new Uint8Array([...bytesOf(request), 0x81, ...size, ...NO_MASK, ...bytesOf(text)])
}

export default async () => {
  await describe('the server of a home', async () => {
    await it('gives the page to whoever opens the address, with or without a code behind it', async () => {
      await withServer(async ({ ask }) => {
        for (const path of ['/', '/K7M2X9PQ']) {
          const { status, head, body } = await ask(path)
          expect(status).toBe(200)
          expect(body).toBe('<p>the page</p>')
          expect(head).toContain('text/html')
        }
      })
    })

    await it('says of a packed file that it is packed, and of every file that it is not to be kept', async () => {
      await withServer(async ({ ask }) => {
        const { head, body } = await ask('/main.js')
        expect(body).toBe('packed')
        expect(head).toContain('Content-Encoding: gzip')
        expect(head).toContain('Cache-Control: no-store')
      })
    })

    await it('gives a game only at its secret place', async () => {
      await withServer(async ({ server, ask }) => {
        const game = server.share(new Map([['maps/a.json', servedFile('maps/a.json', bytesOf('{}'))]]))
        const other = server.share(new Map())
        expect(/^\/game\/[0-9a-f]{32}\/$/.test(game)).toBe(true)
        expect(game).not.toBe(other)
        expect((await ask(`${game}maps/a.json`)).body).toBe('{}')
        expect((await ask(`${other}maps/a.json`)).status).toBe(404)
        expect((await ask('/game/maps/a.json')).status).toBe(404)
        expect((await ask('/maps/a.json')).status).toBe(404)
      })
    })

    await it('gives the same files at the same place, so that whoever comes back sees that it is their game', async () => {
      await withServer(async ({ server }) => {
        const files = new Map()
        expect(server.share(files)).toBe(server.share(files))
      })
    })

    await it('finds a file whose name has a space or a letter of another language', async () => {
      await withServer(async ({ server, ask }) => {
        const name = 'maps/Omas Küche 100%.json'
        const game = server.share(new Map([[name, servedFile(name, bytesOf('{}'))]]))
        expect((await ask(`${game}${encodeURI(name)}`)).body).toBe('{}')
      })
    })

    await it('has no list of what is there and no way out of it', async () => {
      const path = GLib.build_filenamev([GLib.get_tmp_dir(), 'not-for-you.txt'])
      GLib.file_set_contents(path, bytesOf('a secret'))
      const deep = '../'.repeat(12)
      const ways = [
        '/game/',
        '/main.js/',
        `/${deep}${path}`,
        `/${encodeURIComponent(deep + path)}`,
        `/${path}`,
        '//main.js',
      ]
      await withServer(async ({ server, ask }) => {
        const game = server.share(new Map())
        for (const way of [...ways, game, `${game}..%2f..%2fmain.js`, `${game}%00`]) {
          const { status, body } = await ask(way)
          expect(`${way} ${status}`).not.toBe(`${way} 200`)
          expect(body).not.toContain('secret')
        }
      })
    })

    await it('answers only to its own name, or a foreign page could give itself the address', async () => {
      await withServer(async ({ server, ask }) => {
        for (const Host of ['games.example', `games.example:${server.port}`, HERE, `localhost:${server.port}`]) {
          const { status, body } = await ask('/', { Host })
          expect(status).toBe(421)
          expect(body).not.toContain('page')
        }
        expect((await say('GET / HTTP/1.0\r\n\r\n', server.port)).status).toBe(421)
      })
    })

    await it('may not be shown inside another page, or be read by one', async () => {
      await withServer(async ({ ask }) => {
        const { head } = await ask('/')
        expect(head).toContain('X-Frame-Options: DENY')
        expect(head).toContain("frame-ancestors 'none'")
        expect(head).toContain('Cross-Origin-Resource-Policy: same-origin')
        expect(head).toContain('X-Content-Type-Options: nosniff')
        expect(head).toContain('Referrer-Policy: no-referrer')
        expect(head).toContain("default-src 'none'")
        expect(head.toLowerCase()).not.toContain('access-control-allow')
      })
    })

    await it('says nothing of the person or the app', async () => {
      await withServer(async ({ ask }) => {
        const { head } = await ask('/')
        expect(/^(server|x-powered-by|set-cookie):/im.test(head)).toBe(false)
      })
    })

    await it('takes only questions, and does not read what somebody wants to leave here', async () => {
      await withServer(async ({ server, ask }) => {
        for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'HEAD', 'CONNECT'])
          expect(`${method} ${(await ask('/', {}, method)).status}`).toBe(`${method} 405`)
        // Soup would wait for all of it, and keep it.
        for (const method of ['POST', 'GET'])
          for (const size of ['Content-Length: 1000000000', 'Transfer-Encoding: chunked']) {
            const head = `${method} / HTTP/1.1\r\nHost: ${server.address}\r\n${size}\r\n\r\n`
            const answer = await say(head, server.port, { ms: 2_000 })
            expect(answer.isClosed).toBe(true)
            expect(answer.body).toBe('')
          }
      })
    })

    await it('cuts off who says nothing, asks half, or speaks https, after a second', async () => {
      await withServer(async ({ server }) => {
        const hello = new Uint8Array([0x16, 3, 1, 2, 0, 1, 0, 1, 0xfc, 3, 3])
        const all = await Promise.all(['', HELLO, hello].map((words) => say(words, server.port)))
        for (const { isClosed, ms } of all) {
          expect(isClosed).toBe(true)
          expect(ms < 2_000).toBe(true)
        }
      })
    })

    await it('lets one device have only so many connections, and more once they are gone', async () => {
      await withServer(async ({ server, ask }) => {
        const waiting = Array.from({ length: 24 }, () => say(HELLO, server.port))
        // They are all there, and none has said yet what it wants.
        await new Promise((resolve) => setTimeout(resolve, 200))
        expect((await ask('/')).status).toBe(0)
        await Promise.all(waiting)
        expect((await ask('/')).status).toBe(200)
      })
    })

    await it('takes the next question over the same connection, or it gets lost on its way', async () => {
      await withServer(async ({ server }) => {
        const question = `GET /main.js HTTP/1.1\r\nHost: ${server.address}\r\n\r\n`
        const { head, body } = await say(question.repeat(3), server.port, {
          until: (text) => text.split('packed').length > 3,
        })
        expect(head.toLowerCase()).not.toContain('connection: close')
        expect(`packed${body}`.split('HTTP/1.1 200').length).toBe(3)
        expect(body.endsWith('packed')).toBe(true)
      })
    })

    await it('answers one device only so often in a minute', async () => {
      await withServer(async ({ ask }) => {
        const all: number[] = []
        for (let count = 0; count < 6; count++) all.push((await ask('/main.js')).status)
        expect(all.join()).toBe('200,200,200,200,200,429')
      }, 5)
    })
  })

  await describe('the socket of a home server', async () => {
    await it('carries what is said both ways, and says whose it is', async () => {
      await withServer(async ({ server, wires }) => {
        const heard: string[] = []
        const answer = say(socketWords(server, 'kcode'), server.port, { until: (text) => text.includes('welcome') })
        await until(() => wires.length > 0)
        const [{ wire, from }] = wires
        wire.onText((text) => {
          heard.push(text)
          wire.send('welcome')
        })
        expect((await answer).status).toBe(101)
        expect(heard.join()).toBe('kcode')
        expect(from).toBe(HERE)
      })
    })

    await it('stays open though nobody says anything for a while', async () => {
      await withServer(async ({ server, wires }) => {
        const answer = say(socketWords(server, 'k'), server.port, { ms: 1_500 })
        await until(() => wires.length > 0)
        let isCut = false
        wires[0].wire.onCut(() => {
          isCut = true
        })
        // Longer than a caller without a question may stay.
        await new Promise((resolve) => setTimeout(resolve, 1_300))
        expect(isCut).toBe(false)
        expect((await answer).isClosed).toBe(false)
      })
    })

    await it('carries the longest thing a line may say', async () => {
      await withServer(async ({ server, wires }) => {
        const long = '€'.repeat(256 * 1024)
        let heard = ''
        const answer = say(socketWords(server, long), server.port, { until: (text) => text.includes('thanks') })
        await until(() => wires.length > 0)
        wires[0].wire.onText((text) => {
          heard = text
          wires[0].wire.send('thanks')
        })
        await answer
        expect(heard === long).toBe(true)
      })
    })

    await it('is opened to no page but its own', async () => {
      await withServer(async ({ server, wires, ask }) => {
        for (const origin of ['http://games.example', `https://${server.address}`, `http://${HERE}`, 'null'])
          expect((await ask(LINE_PATH, socketHead(origin))).status).toBe(403)
        const { Origin: _none, ...without } = socketHead('')
        expect((await ask(LINE_PATH, without)).status).toBe(403)
        const rebound = { ...socketHead(`http://${server.address}`), Host: 'games.example' }
        expect((await ask(LINE_PATH, rebound)).status).toBe(421)
        await ask(`${LINE_PATH}/more`, socketHead(`http://${server.address}`))
        expect(wires.length).toBe(0)
      })
    })

    await it('hears nothing that is longer than a line may say, and nothing packed', async () => {
      await withServer(async ({ server, wires }) => {
        const answer = await say(socketWords(server, 'a', 1_000_000), server.port)
        expect(answer.isClosed).toBe(true)
        const heard: string[] = []
        for (const { wire } of wires) wire.onText((text) => heard.push(text))
        expect(heard.length).toBe(0)
        const head = { ...socketHead(`http://${server.address}`), 'Sec-WebSocket-Extensions': 'permessage-deflate' }
        const packed = Object.entries({ Host: server.address, ...head }).map((one) => `${one.join(': ')}\r\n`)
        const isWhole = (text: string) => text.includes('\r\n\r\n')
        const { head: said } = await say(`GET ${LINE_PATH} HTTP/1.1\r\n${packed.join('')}\r\n`, server.port, {
          until: isWhole,
        })
        expect(said).toContain('101')
        expect(said.toLowerCase()).not.toContain('extensions')
      })
    })
  })

  await describe('where a home server listens', async () => {
    await it('is one address and no other', async () => {
      await withServer(async ({ server }) => {
        let isRefused = false
        await say(HELLO, server.port, { address: '127.0.0.2' }).catch(() => {
          isRefused = true
        })
        expect(isRefused).toBe(true)
      })
    })

    await it('is the next port when the first is taken', async () => {
      await withServer(async ({ server }) => {
        const second = HomeServer.open({ address: HERE, ports: [server.port, 0], page: PAGE, onWire: () => {} })
        expect(second.port).not.toBe(server.port)
        second.close()
        expect(() => HomeServer.open({ address: HERE, ports: [server.port], page: PAGE, onWire: () => {} })).toThrow()
      })
    })

    await it('is nowhere once it is closed, and whoever had a socket is cut off', async () => {
      await withServer(async ({ server, wires }) => {
        const goodbye = '\x88\x02\x03\xe9'
        const answer = say(socketWords(server, 'k'), server.port, { until: (text) => text.includes(goodbye) })
        await until(() => wires.length > 0)
        server.close()
        // 1001: we are going away.
        expect((await answer).body).toContain(goodbye)
        let isRefused = false
        await say(HELLO, server.port).catch(() => {
          isRefused = true
        })
        expect(isRefused).toBe(true)
      })
    })
  })
}
