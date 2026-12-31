import type {
  EntityDefinition,
  FlagData,
  ItemDefinition,
  MapData,
  MapReference,
  RoutineDefinition,
  SpriteSetData,
  TaskData,
} from '@pixelrpg/engine'

import type { PlacedThing } from './placed-things.ts'

/** How long something deleted can be brought back. */
export const KEPT_DAYS = 30

export const DAY_MS = 24 * 60 * 60 * 1000

interface Deleted {
  readonly deletedAt: number
}

/** A deleted map with all that is needed to bring it back. */
export interface DeletedMap extends Deleted {
  readonly kind: 'map'
  readonly reference: MapReference
  readonly mapData: MapData
  /** The maps that came after it in the list. */
  readonly followedBy: readonly string[]
  /** Whether something on another map led to it. */
  readonly wasLedTo: boolean
}

/** Where a thing stood, and what that map was called: the map can be gone by the time it matters. */
export interface KeptPlace extends PlacedThing {
  readonly mapName: string
}

/** A person or a thing of the Library, with its places on maps. */
export interface DeletedEntity extends Deleted {
  readonly kind: 'entity'
  readonly entity: EntityDefinition
  readonly wasPlayer: boolean
  readonly places: readonly KeptPlace[]
}

export interface DeletedItem extends Deleted {
  readonly kind: 'item'
  readonly item: ItemDefinition
}

export interface DeletedRoutine extends Deleted {
  readonly kind: 'routine'
  readonly routine: RoutineDefinition
}

export interface DeletedTask extends Deleted {
  readonly kind: 'task'
  readonly task: TaskData
  /** Its own flag, when that went with it. */
  readonly flag?: FlagData
  /** The tasks that came before it in the list. */
  readonly after: readonly string[]
}

export interface DeletedFlag extends Deleted {
  readonly kind: 'flag'
  readonly flag: FlagData
}

/** A tileset or an appearance. Its picture is kept beside it, see {@link DeletedParts.pictureOf}. */
export interface DeletedSheet extends Deleted {
  readonly kind: 'sheet'
  readonly sheet: SpriteSetData
  /** The maps that had it, without a tile of it. */
  readonly onMaps: readonly string[]
}

/** A part of a game that somebody deleted. */
export type DeletedPart =
  | DeletedMap
  | DeletedEntity
  | DeletedItem
  | DeletedRoutine
  | DeletedTask
  | DeletedFlag
  | DeletedSheet

export type PartKind = DeletedPart['kind']

/** The deleted part of one kind. */
export type PartOf<K extends PartKind> = Extract<DeletedPart, { kind: K }>

/** What {@link DeletedParts.keep} is given; it knows the time itself. */
export type PartToKeep = { [K in PartKind]: Omit<PartOf<K>, 'deletedAt'> }[PartKind]

/** The id it had in the game, unique among the parts of its kind. */
export function partId(part: PartToKeep): string {
  switch (part.kind) {
    case 'map':
      return part.reference.id
    case 'entity':
      return part.entity.id
    case 'item':
      return part.item.id
    case 'routine':
      return part.routine.id
    case 'task':
      return part.task.id
    case 'flag':
      return part.flag.id
    case 'sheet':
      return part.sheet.id
  }
}

/** Where they are when the app is closed. */
export interface DeletedPartsDisk {
  /** Those of the game at `projectPath`; what is older than {@link KEPT_DAYS} is dropped, of every game. */
  read(projectPath: string, now: number): DeletedPart[]
  /** `picture`: the file of a sheet; the two come and go together. */
  write(projectPath: string, part: DeletedPart, picture?: Uint8Array): void
  readPicture(projectPath: string, kind: PartKind, id: string): Uint8Array | null
  remove(projectPath: string, kind: PartKind, id: string): void
}

const keyOf = (kind: PartKind, id: string) => `${kind}/${id}`

/**
 * What was deleted from the open game, for {@link KEPT_DAYS} days.
 *
 * It is with the app and not in the folder of the game: whoever gives a game
 * away gives what is in it, and not what they took out (`kept-games.ts`).
 */
export class DeletedParts {
  private readonly parts = new Map<string, DeletedPart>()
  /** Of what was deleted since the game was opened; the others stay on the disk until they are asked for. */
  private readonly pictures = new Map<string, Uint8Array>()
  private projectPath: string | null = null

  /** Told when there is one more or one less. */
  onChanged: () => void = () => {}

  /** Without `disk` they last as long as the game is open. */
  constructor(
    private readonly disk: DeletedPartsDisk | null = null,
    private readonly now: () => number = Date.now,
  ) {}

  open(projectPath: string | null): void {
    this.projectPath = projectPath
    this.parts.clear()
    this.pictures.clear()
    if (!projectPath) return
    for (const part of this.disk?.read(projectPath, this.now()) ?? []) {
      this.parts.set(keyOf(part.kind, partId(part)), part)
    }
  }

  keep(part: PartToKeep, picture?: Uint8Array): void {
    this.put({ ...part, deletedAt: this.now() }, picture)
  }

  /** An edit that was on its way when the part was deleted. It keeps its date; one that is not kept any more stays gone. */
  amend(part: PartToKeep, picture?: Uint8Array): void {
    const deletedAt = this.parts.get(keyOf(part.kind, partId(part)))?.deletedAt
    if (deletedAt !== undefined) this.put({ ...part, deletedAt }, picture)
  }

  /** Another one needs the id of `part`: it stays as `next`, from the same day and with the same picture. */
  rename(part: DeletedPart, next: DeletedPart): void {
    const [kind, id] = [part.kind, partId(part)]
    this.put(next, this.pictureOf(kind, id) ?? undefined)
    this.drop(kind, id)
  }

  private put(part: DeletedPart, picture?: Uint8Array): void {
    // A copy: whoever still holds the old one may write in it.
    const kept = JSON.parse(JSON.stringify(part)) as DeletedPart
    const key = keyOf(part.kind, partId(part))
    this.parts.set(key, kept)
    if (picture) this.pictures.set(key, picture)
    if (this.projectPath) this.disk?.write(this.projectPath, kept, picture)
    this.onChanged()
  }

  /** It is back. */
  drop(kind: PartKind, id: string): void {
    if (!this.parts.delete(keyOf(kind, id))) return
    this.pictures.delete(keyOf(kind, id))
    if (this.projectPath) this.disk?.remove(this.projectPath, kind, id)
    this.onChanged()
  }

  /** The file that was kept with it. */
  pictureOf(kind: PartKind, id: string): Uint8Array | null {
    const picture = this.pictures.get(keyOf(kind, id))
    if (picture || !this.projectPath) return picture ?? null
    return this.disk?.readPicture(this.projectPath, kind, id) ?? null
  }

  /** Those of one kind. The one that was deleted last comes first. */
  list<K extends PartKind>(kind: K): PartOf<K>[] {
    const oldest = this.now() - KEPT_DAYS * DAY_MS
    return [...this.parts.values()]
      .filter((part): part is PartOf<K> => part.kind === kind && part.deletedAt >= oldest)
      .sort((one, other) => other.deletedAt - one.deletedAt)
  }

  find<K extends PartKind>(kind: K, id: string): PartOf<K> | null {
    return this.list(kind).find((part) => partId(part) === id) ?? null
  }
}
