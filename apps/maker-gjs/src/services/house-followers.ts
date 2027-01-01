import {
  type Command,
  editedLike,
  type HouseWay,
  listPlaces,
  looksWithHouse,
  type MapData,
  type MapResource,
  type ObjectPlacement,
  PlaceObjectCommand,
  sameJsonValue,
  takenBack,
  withArrivals,
  withLooks,
} from '@pixelrpg/engine'

import { type ListOwner, listOwners, waysToHouse } from './list-owners.ts'
import type { MadeWithStep } from './made-with-steps.ts'
import type { ProjectStore } from './project-store.ts'

/** What leads to a house or looks at it, as it was and as it has to be once the house stands elsewhere. */
export interface HouseFollower<Owner extends ListOwner = ListOwner> {
  readonly owner: Owner
  readonly now: Owner['record']
}

type FollowerStore = Pick<
  ProjectStore,
  'changePlacement' | 'data' | 'mapDatas' | 'upsertEntity' | 'upsertItem' | 'upsertRoutine'
>

/** Everything of the game that has to follow a house that was moved on its map. `painted` is that map as it is now. */
export function followersOf(way: HouseWay, store: Pick<ProjectStore, 'data' | 'mapDatas'>, painted?: MapResource) {
  const { data } = store
  if (!data) return []
  const maps: readonly MapData[] = store.mapDatas()
  const leads = waysToHouse(way, data.entityLibrary ?? [], painted)
  const looks = looksWithHouse({ ...way, area: way.from.area })
  return listOwners(data, maps, listPlaces(data, maps)).flatMap((owner): HouseFollower[] => {
    const { isCertain, moved } = looks(owner.runsAt)
    const led = withArrivals(owner.record, leads(owner.onMaps))
    const now = isCertain ? withLooks(led, moved) : led
    return sameJsonValue(now, owner.record) ? [] : [{ owner, now }]
  })
}

/** Lets them follow: those of the open map in the step that moved the house, the others beside it. */
export function letFollow(
  followers: readonly HouseFollower[],
  store: FollowerStore,
  open: { readonly mapId: string; join(command: Command): void },
): MadeWithStep {
  const isOpen = ({ owner }: HouseFollower) => owner.kind === 'placement' && owner.mapId === open.mapId
  for (const { now, owner } of followers.filter(isOpen)) {
    open.join(new PlaceObjectCommand({ placement: now as ObjectPlacement, replaced: owner.record as ObjectPlacement }))
  }
  const others = followers.filter((one) => !isOpen(one))
  const go = (isBack: boolean) => {
    for (const one of others) change(one, store, isBack)
  }
  go(false)
  return { undone: () => go(true), beforeRedo: () => go(false) }
}

/** What somebody else changed since stays, both ways. */
function change({ owner, now }: HouseFollower, store: FollowerStore, isBack: boolean): void {
  const ends = <T>(was: T): [T, T] => (isBack ? [now as unknown as T, was] : [was, now as unknown as T])
  if (owner.kind === 'entity') {
    const [from, to] = ends(owner.record)
    store.upsertEntity(to, 'game', from)
  } else if (owner.kind === 'item') {
    const [from, to] = ends(owner.record)
    store.upsertItem(to, from)
  } else if (owner.kind === 'routine') {
    const [from, to] = ends(owner.record)
    store.upsertRoutine(to, from)
  } else {
    const [from, to] = ends(owner.record)
    store.changePlacement(owner.mapId, owner.record.id, (thing) => {
      const changed = isBack ? takenBack(thing, from, to) : editedLike(thing, from, to)
      return sameJsonValue(changed, thing) ? null : changed
    })
  }
}
