/** Several people with one game and its files, for specs about what they draw. */

import { until } from '@pixelrpg/engine/until'

import { gameOnDisk, type Person, personOf } from './random-game.test-data.ts'
import { compare } from './same-game.test-data.ts'
import { type Rig, type Side, twoGames } from './two-games.test-data.ts'

export class Table {
  private made = 0

  private constructor(
    readonly rig: Rig,
    readonly host: Person,
    readonly guests: Person[],
  ) {}

  static async with(friends: number, later = 0, sheet?: Parameters<typeof gameOnDisk>): Promise<Table> {
    const rig = await twoGames({ friends: friends + later })
    rig.host.resource = await gameOnDisk(...(sheet ?? []))
    const host = personOf(rig.host)
    rig.host.attach = (session) => host.store.setCollabSession(session)
    const table = new Table(rig, host, [])
    for (const side of rig.guests.slice(0, friends)) await table.join(side)
    return table
  }

  async join(side: Side = this.rig.guests[this.guests.length]): Promise<Person> {
    side.attach = (session) => {
      const person = personOf(side)
      this.guests.push(person)
      person.store.setCollabSession(session)
    }
    await this.rig.join(side)
    return this.guests.at(-1) as Person
  }

  get people(): Person[] {
    return [this.host, ...this.guests]
  }

  /** Until everything has come to everybody: messages come in the order they were sent. */
  async quiet(): Promise<void> {
    for (const from of this.people) {
      const word = `${from.side.name} ${this.made++}`
      from.store.renameProject(word)
      await until(() => this.people.every(({ store }) => store.data?.name === word))
    }
    await until(() => this.people.every(({ side }) => !side.session?.projectRecord?.isLoading))
  }

  get differences(): string[] {
    return this.guests.flatMap((guest) => compare(this.host, guest))
  }
}
