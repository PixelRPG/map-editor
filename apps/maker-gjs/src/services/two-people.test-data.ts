/** Two people in one game with real stores, and a line that only carries when it is told to. */

import { GameProjectResource } from '@pixelrpg/engine'
import { dice } from '@pixelrpg/engine/dice'
import { until } from '@pixelrpg/engine/until'

import { deletedPartsDisk } from './deleted-parts.disk.ts'
import { DeletedParts } from './deleted-parts.ts'
import type { LoadedProject } from './project-loader.ts'
import { gameOnDisk, type Person, personOf, picture } from './random-game.test-data.ts'
import { type Rig, type Side, twoGames, wait } from './two-games.test-data.ts'

/** Steps somebody drew on a picture of it. */
const STEPS = [
  { id: 'picture', duration: 400 },
  { id: 'one', duration: 200, x: 0, y: 0, colours: { a: '#3a6fb0' }, rows: ['a'] },
]

/** A sheet of four tiles, ready to be brought in. The last one moves. */
export function smallSheet(id: string, name: string, seed: number) {
  const sprites = [0, 1, 2, 3].map((tile) => ({
    id: tile,
    col: tile % 2,
    row: Math.floor(tile / 2),
    ...(tile === 3 && { moves: { steps: STEPS } }),
  }))
  const size = { spriteWidth: 16, spriteHeight: 16, columns: 2, rows: 2 }
  const data = { version: '1.0.0', id, name, ...size, sprites }
  return { data, sourcePath: '', image: picture(dice(seed), 32) } as never
}

/** Close the game of `person` and open it again. */
export async function openAgain({ side, store }: Person): Promise<void> {
  const again = new GameProjectResource(store.resource?.path ?? '', { preloadAllMaps: true })
  await again.load()
  side.opened(again)
  store.setProject({ resource: again, projectPath: again.path } as unknown as LoadedProject)
}

export class Two {
  private held: Record<'host' | 'guest', (() => void) | null> = { host: null, guest: null }
  private made = 0

  private constructor(
    readonly rig: Rig,
    readonly host: Person,
    readonly guest: Person,
  ) {}

  private get people(): Person[] {
    return [this.host, this.guest, ...this.others]
  }

  /** Who came later. */
  private readonly others: Person[] = []

  /** In the game of people at random, or in `game`, which the host has open. */
  static async meet(friends = 1, game?: GameProjectResource): Promise<Two> {
    const rig = await twoGames({ friends })
    rig.host.resource = game ?? (await gameOnDisk())
    const host = personOf(rig.host, new DeletedParts(deletedPartsDisk()))
    rig.host.attach = (session) => host.store.setCollabSession(session)
    return new Two(rig, host, await Two.join(rig, rig.guest))
  }

  private static async join(rig: Rig, side: Side): Promise<Person> {
    let person: Person | null = null
    side.attach = (session) => {
      person = personOf(side)
      person.store.setCollabSession(session)
    }
    await rig.join(side)
    return person as unknown as Person
  }

  /** Somebody else comes in. */
  async joined(): Promise<Person> {
    const person = await Two.join(this.rig, this.rig.guests[this.others.length + 1])
    this.others.push(person)
    return person
  }

  /** What `from` says waits from now on. */
  hold(from: 'host' | 'guest'): void {
    this.held[from] = this.rig.hold(from)
  }

  /** What waits arrives. A sheet in it is still being read then. */
  async hear(from: 'host' | 'guest'): Promise<void> {
    this.held[from]?.()
    this.held[from] = null
    await wait()
  }

  /** Until every sheet that is there has been read from its files. */
  async read(): Promise<void> {
    await until(() =>
      this.people.every(({ side, store }) =>
        store.data?.spriteSets.every(({ id }) => side.resource?.spriteSets.get(id)?.data !== undefined),
      ),
    )
    await wait()
  }

  /** Until nothing is on its way, answers to it included. */
  async quiet(): Promise<void> {
    const { people } = this
    for (let i = 0; i < 2; i++) {
      for (const from of people) {
        const word = `${from.side.name} ${this.made++}`
        from.store.renameProject(word)
        await until(() => people.every(({ store }) => store.data?.name === word))
      }
      await this.read()
      await until(() => people.every(({ side }) => !side.session?.projectRecord?.isLoading))
    }
  }

  /** A sheet both have, on the map `room`. */
  async sheet(): Promise<string> {
    const made = await this.host.store.comingSheets.import(smallSheet(`sheet-${this.made++}`, 'Sheet', this.made))
    const id = made?.id ?? ''
    this.host.store.mapSheets.put('room', id)
    return id
  }
}
