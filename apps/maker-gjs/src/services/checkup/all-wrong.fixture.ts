import type { CheckupLink, CheckupRow, GameCheckupInput } from '../game-checkup.model.ts'
import type { UsageOwnerRow } from '../usage-owner.model.ts'

/** A game in which everything is wrong at once, for what the Checkup says and in which order. */

const link: CheckupLink = { action: 'win.open-object', target: 'x' }
const owner = (ownerName: string): UsageOwnerRow => ({ ownerKind: 'thing', ownerName, mapName: null, link })
const placed = (...ids: string[]) => ids.map((id) => ({ mapId: 'yard', placementId: id, name: id }))
/** Six of a kind that lists five. */
const six = <T>(one: (n: number) => T): T[] => Array.from({ length: 6 }, (_, n) => one(n))
const lacking = (name: string) => ({ library: [{ id: name, name }], placed: placed(`${name} here`) })
const row = (fact: CheckupRow['fact'], severity: CheckupRow['severity']): CheckupRow => ({
  id: fact.kind,
  fact,
  severity,
  link,
})
const waits = { asker: owner('gate'), waitsFor: 'flag', name: 'f', giver: 'nobody' } as const
const held = { kind: 'held-gate', gateName: 'g', plateName: 'p', mapName: 'Yard', needs: 2, others: 0 } as const

/** Required, so that nothing new is left out of it. */
export const ALL_WRONG: Required<GameCheckupInput> = {
  playerActorId: null,
  characterIds: ['anna'],
  startMapId: 'yard',
  maps: ['yard', 'cave', 'hut', ...six((n) => `m${n}`)].map((id) => ({ id, name: id, spriteSetIds: ['trees'] })),
  doors: six((n) => ({ from: 'yard', to: null, placementId: `door${n}` })),
  ways: [
    { from: 'cave', to: 'hut' },
    { from: 'hut', to: 'cave' },
  ],
  arrivalsInWalls: [true, false].map((isForEver) => ({ ...placed('door')[0], isForEver })),
  noEnd: {
    row: row({ kind: 'no-end', why: 'waits', ...waits }, 'problem'),
    shut: row({ kind: 'stays-shut', name: 'gate', mapName: 'Yard', waits }, 'hint'),
  },
  start: {
    why: 'wall',
    start: { mapId: 'yard', placementId: 'start', owner: { kind: 'thing', id: 'start' } },
    isForEver: false,
  },
  goneTooEarly: row({ kind: 'gone-too-early', name: 'n', mapName: 'Yard', itemName: 'i', others: 0 }, 'hint'),
  forSeveral: [
    row({ ...held, why: 'short-of', players: 1 }, 'problem'),
    row({ ...held, why: 'too-far', players: 2 }, 'hint'),
    row({ kind: 'alone-no-end', name: 'gate', needs: 2 }, 'hint'),
  ],
  beyondTheEdge: placed('far'),
  picturesGone: [owner('blurred')],
  thingsGone: [{ mapId: 'yard', count: 1 }],
  tilesGone: [{ mapId: 'yard', count: 2 }],
  outOfReach: placed('island'),
  onWall: placed('coin'),
  walledIn: (['around', 'behind'] as const).map((walled) => ({ ...placed(walled)[0], walled })),
  missingPictures: [{ spriteSetId: 'trees', name: 'Trees', file: 'trees.png' }],
  unreadOnSheets: [
    { spriteSetId: 'trees', name: 'Trees', pieces: [{ index: 0, at: null }], buildings: [{ index: 0, name: 'Hut' }] },
  ],
  missingMaps: [],
  unreadEntries: ['q'],
  unreadOnMaps: [{ mapId: 'yard', names: ['z'] }],
  hardToRead: true,
  heroCannotFight: true,
  heroWithoutSwing: { id: 'hero' },
  othersCannotFight: [{ player: 2, id: 'ben', name: 'Ben' }],
  oldBridges: true,
  halfEnemies: lacking('ghost'),
  silentThings: lacking('sign'),
  withoutWords: placed('mute'),
  emptyLines: [{ ...placed('blank')[0], row: { kind: 'words' } }],
  neverLifted: placed('stone'),
  goldInVain: placed('inn'),
  askForGoldInVain: [owner('miser')],
  seenAtTheStart: placed('wolf'),
  systemsOff: [{ systemId: 'combat', label: 'Fighting', firstUser: 'wolf', others: 0, link, users: [owner('wolf')] }],
  lostTaskRefs: [{ taskId: 't', title: 'T', kind: 'item', refId: 'gone' }],
  tasksNeverDone: six((n) => ({ taskId: `t${n}`, title: `T${n}` })),
  itemsNobodyGives: six((n) => ({ itemName: `gem${n}`, askers: [owner('asker')] })),
  tooFewKeys: six((n) => ({ itemName: `key${n}`, count: 1, gates: [owner('a'), owner('b')] })),
  groundHoles: [{ mapId: 'yard', count: 3 }],
  languages: [{ code: 'de', label: 'Deutsch', missing: 2 }],
  unseenEnemies: 1,
  unseenPeople: 1,
  withoutStops: six((n) => placed(`walker${n}`)[0]),
  startsTooMany: placed('start2'),
  selfTeleports: [true, false].map((certain) => ({ ...placed(`ring ${certain}`)[0], certain })),
  neverHappens: [{ owner: { ownerKind: 'thing', ownerName: 'cut' }, link }],
  neverTheirTurn: [{ owner: { ownerKind: 'thing', ownerName: 'below' }, link }],
  askForNobody: [owner('nobody')],
  askForAbsent: [owner('absent')],
  askForTooMany: { atLeast: 4, players: 2, owners: [owner('crowd')] },
  askForGoneTasks: [owner('task')],
  askForGoneAnswers: [owner('answer')],
  flagsNeverSet: [
    { flagName: 'f', isChanged: false, asker: { ...owner('waiter'), link: { ...link, target: 'waiter' } } },
  ],
  leadBeyond: [owner('beyond')],
  needGoneThings: [owner('needy')],
  unfinished: [{ name: 'half', link }],
  left: [
    { kind: 'item', id: 'pebble', name: 'Pebble', link },
    { kind: 'flag', id: 'old', name: 'Old', link },
  ],
  isMeantSo: ({ kind }) => kind === 'flag',
}
