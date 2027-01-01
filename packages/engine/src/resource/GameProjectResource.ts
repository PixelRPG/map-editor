import { Logger } from 'excalibur'
import { GameProjectFormat } from '../format/GameProjectFormat'
import { MapFormat } from '../format/MapFormat.ts'
import { castAnimationsOf } from '../format/migrate-definitions.ts'
import { migrateMapFlags } from '../format/migrate-flags'
import { migrateMapItems } from '../format/migrate-items'
import { dropStandIns } from '../format/unread-entries.ts'
import { type UnreadPiece, unreadPiecesOf } from '../format/unread-pieces.ts'
import type { GameProjectData, GameProjectResourceOptions, MapData, SpriteSetReference } from '../types'
import { loadTextFile } from '../utils'
import type { SpriteSetData } from '../types/data/SpriteSetData.ts'
import { extractDirectoryPath, getFilename, joinPaths } from '../utils/url'
import { MapResource } from './MapResource'
import { readingProjectFile } from './project-file.error.ts'
import { type UnreadBuilding, unreadBuildingsOf } from './sheet-building.ts'
import { pictured, SpriteSetResource } from './SpriteSetResource'

/** A sheet that opened without some of what it calls one picture, or a building. */
export interface UnreadOnSheet {
  readonly spriteSetId: string
  readonly name: string
  readonly pieces: readonly UnreadPiece[]
  readonly buildings: readonly UnreadBuilding[]
}

/** A sprite set nothing can be drawn from: its picture did not load, or the sheet itself could not be read. */
export interface MissingPicture {
  readonly spriteSetId: string
  /** The set's own name, or its id. */
  readonly name: string
  /** The name of the file that is missing, `''` when the picture is not a file. */
  readonly file: string
}

/** A map of the project whose file could not be read. */
export interface MissingMap {
  readonly mapId: string
  readonly name: string
  readonly file: string
}

/**
 * Resource class for loading a complete game project into Excalibur
 */
export class GameProjectResource {
  /**
   * The loaded game project data
   */
  data!: GameProjectData

  /**
   * Configuration options
   */
  private readonly headless: boolean = false
  private readonly baseDir: string = ''
  private readonly filename: string = ''
  private readonly preloadAllMaps: boolean = false
  /**
   * Set when loading a map changed this project's flag list (an old map
   * named flags by text). The host that owns the file must save the project,
   * or the saved map holds ids whose names are lost.
   */
  public flagsMigrated = false
  /** Same for item ids an old map named by free text. */
  public itemsMigrated = false
  /** The sheets that took the movements of an old cast: their files must be saved before the project. */
  public readonly sheetsMigrated = new Set<string>()
  private readonly preloadAllSpriteSets: boolean = true
  private readonly customInitialMapId?: string
  private readonly hostProjectData: GameProjectResourceOptions['projectData']
  private readonly hostMapData: GameProjectResourceOptions['mapData']

  /**
   * Store of all maps and sprite sets
   */
  private mapResources: Map<string, MapResource> = new Map()
  private readonly mapsLoading: Map<string, Promise<MapResource>> = new Map()
  private spriteSetResources: Map<string, SpriteSetResource> = new Map()
  private readonly unreadMaps = new Set<string>()
  private readonly unreadSheets = new Set<string>()

  /**
   * Flag to indicate if the resource is loaded
   */
  private _isLoaded: boolean = false

  /**
   * Logger for debugging
   */
  private logger = Logger.getInstance()

  /**
   * Get all loaded maps
   */
  public get maps(): Map<string, MapResource> {
    return this.mapResources
  }

  /**
   * Get all loaded sprite sets
   */
  public get spriteSets(): Map<string, SpriteSetResource> {
    return this.spriteSetResources
  }

  /**
   * Get a map resource by ID
   */
  public getMapResource(id: string): MapResource | undefined {
    return this.mapResources.get(id)
  }

  /** A map to be changed without being shown. One that was never opened here is the host's own. */
  public getMapForData(id: string): MapResource | undefined {
    const data = this.mapResources.has(id) ? undefined : this.hostMapData?.(id)
    return data ? MapResource.ofData(data) : this.mapResources.get(id)
  }

  constructor(path: string, options?: GameProjectResourceOptions) {
    this.headless = options?.headless ?? this.headless
    this.baseDir = options?.baseDir ?? extractDirectoryPath(path)
    this.filename = getFilename(path)
    this.preloadAllMaps = options?.preloadAllMaps ?? this.preloadAllMaps
    this.preloadAllSpriteSets = options?.preloadAllSpriteSets ?? this.preloadAllSpriteSets
    this.customInitialMapId = options?.initialMapId
    this.hostProjectData = options?.projectData
    this.hostMapData = options?.mapData

    this.logger.debug(`GameProjectResource created with path: ${path}`)
  }

  /**
   * Loads the game project data from JSON
   */
  protected async loadGameProjectData(path: string): Promise<GameProjectData> {
    try {
      this.logger.debug(`Loading game project data from: ${path}`)
      const data = await readingProjectFile(path, async () => GameProjectFormat.open(await loadTextFile(path)))
      this.logger.debug(`Loaded game project: ${data.name} (ID: ${data.id})`)
      return data
    } catch (error) {
      this.logger.error(`Error loading game project data: ${error}`)
      throw error
    }
  }

  /**
   * Loads all sprite sets in the game project. One that cannot be read is left
   * out, see {@link missingPictures}: the game opens without its pictures.
   */
  protected async loadSpriteSets(): Promise<void> {
    if (!this.data.spriteSets || this.data.spriteSets.length === 0) {
      this.logger.warn('No sprite sets found in game project')
      return
    }

    // Side by side: one after the other, every file waits for a turn of the
    // main loop, and while a loading screen is drawn those are slow.
    const loads = await Promise.allSettled(this.data.spriteSets.map((ref) => this.loadSpriteSet(ref)))
    // In the project's order, whichever was there first.
    loads.forEach((load, i) => {
      const { id } = this.data.spriteSets[i]
      if (load.status === 'rejected') {
        this.logger.error(`Failed to load sprite set ${id}: ${load.reason}`)
        this.unreadSheets.add(id)
        return
      }
      this.takeCastAnimations(id, load.value)
      this.spriteSetResources.set(id, load.value)
    })

    this.logger.info(`Loaded ${this.spriteSetResources.size} sprite sets`)
  }

  /** In an old game the movements belong to the cast; one that already has its own keeps them. */
  private takeCastAnimations(id: string, { data }: SpriteSetResource): void {
    const animations = castAnimationsOf(this.data).get(id)
    if (!animations || data.characterAnimations) return
    data.characterAnimations = animations
    this.sheetsMigrated.add(id)
  }

  private async loadSpriteSet({ path }: SpriteSetReference): Promise<SpriteSetResource> {
    const set = new SpriteSetResource(joinPaths(this.baseDir, path), { headless: this.headless })
    await set.load()
    return set
  }

  /**
   * Load all maps referenced in the project. One that cannot be read is left
   * out, see {@link missingMaps}: the others open.
   */
  protected async loadMaps(): Promise<void> {
    if (!this.data.maps || this.data.maps.length === 0) {
      this.logger.warn('No maps found in game project')
      return
    }

    // Process each map
    for (const map of this.data.maps) {
      await this.loadMapIfReadable(map.id)
    }

    this.logger.info(`Loaded ${this.mapResources.size} maps`)
  }

  private async loadMapIfReadable(mapId: string): Promise<void> {
    try {
      await this.loadMap(mapId)
    } catch {
      // Said and remembered where it failed.
    }
  }

  /** Keeps the maps in the order of the project: one that is loaded later may belong between the others. */
  private sortMaps(): void {
    for (const { id } of this.data.maps) {
      const map = this.mapResources.get(id)
      if (!map) continue
      this.mapResources.delete(id)
      this.mapResources.set(id, map)
    }
  }

  /**
   * Loads a single map by ID
   */
  private async _loadMap(mapId: string): Promise<MapResource> {
    const mapEntry = this.data.maps.find((map) => map.id === mapId)
    if (!mapEntry) {
      throw new Error(`Map with ID ${mapId} not found in game project`)
    }

    try {
      // Handle external map reference
      const fullPath = joinPaths(this.baseDir, mapEntry.path)
      const resource = new MapResource(fullPath, {
        headless: this.headless,
        preloadedSpriteSets: this.spriteSetResources,
        mapData: this.hostMapData?.(mapId),
      })

      await resource.load()
      this.keepMap(mapId, resource)
      this.logger.debug(`Loaded map: ${mapId} from ${fullPath}`)
      return resource
    } catch (error) {
      this.logger.error(`Failed to load map ${mapId}: ${error}`)
      this.unreadMaps.add(mapId)
      throw error
    }
  }

  private keepMap(mapId: string, resource: MapResource): void {
    // An old map still names flags by their typed text; the project owns the ids.
    if (resource.mapData && migrateMapFlags(this.data, resource.mapData)) this.flagsMigrated = true
    if (resource.mapData && migrateMapItems(this.data, resource.mapData)) this.itemsMigrated = true
    dropStandIns(this.data)
    this.mapResources.set(mapId, resource)
    this.sortMaps()
    this.unreadMaps.delete(mapId)
  }

  /**
   * Take in a new map the project already names, from a copy of its data. It is
   * there at once: while a file is read, whoever asks what is on the maps
   * would miss it.
   */
  addMap(mapData: MapData): void {
    const { id } = mapData
    const entry = this.data.maps.find((map) => map.id === id)
    if (!entry) throw new Error(`Map with ID ${id} not found in game project`)
    const resource = new MapResource(joinPaths(this.baseDir, entry.path), {
      headless: this.headless,
      preloadedSpriteSets: this.spriteSetResources,
    })
    resource.useData(MapFormat.open(JSON.stringify(mapData)))
    this.keepMap(id, resource)
  }

  /**
   * Loads the game project
   */
  async load(): Promise<GameProjectData> {
    try {
      const t0 = Date.now()
      // Load the game project data
      const fullPath = joinPaths(this.baseDir, this.filename)
      this.data = this.hostProjectData ?? (await this.loadGameProjectData(fullPath))
      const tData = Date.now()

      // Determine initial map ID
      const initialMapId = this.customInitialMapId || this.data.startup.initialMapId

      // Load sprite sets if configured to preload
      if (this.preloadAllSpriteSets) {
        await this.loadSpriteSets()
      }
      const tSheets = Date.now()

      // Load all maps if configured to preload
      if (this.preloadAllMaps) {
        await this.loadMaps()
      }

      // Whoever wants to show it asks for it again, and is told then.
      if (!this.unreadMaps.has(initialMapId)) await this.loadMapIfReadable(initialMapId)
      const tMaps = Date.now()

      this._isLoaded = true
      this.logger.info(
        `Game project "${this.data.name}" loaded successfully ` +
          `(data ${tData - t0}ms, sprite sets ${tSheets - tData}ms, maps ${tMaps - tSheets}ms)`,
      )

      return this.data
    } catch (error) {
      this.logger.error(`Failed to load game project: ${error}`)
      throw error
    }
  }

  /**
   * Checks if the resource is loaded
   */
  get isLoaded(): boolean {
    return this._isLoaded
  }

  /**
   * Loads a map by ID
   * If the map is not already loaded, it will be loaded first otherwise it will return the existing map resource
   */
  async loadMap(mapId: string): Promise<MapResource> {
    if (this.mapResources.has(mapId)) {
      return this.mapResources.get(mapId)!
    }

    // One load per map: two would each hold their own copy of its data.
    let loading = this.mapsLoading.get(mapId)
    if (!loading) {
      loading = this._loadMap(mapId).finally(() => this.mapsLoading.delete(mapId))
      this.mapsLoading.set(mapId, loading)
    }
    return await loading
  }

  /**
   * Get a map resource by ID (returns data, not resource)
   * @param id Map ID
   * @returns Map data or null if not found
   */
  async getMap(id: string): Promise<MapData | null> {
    try {
      const mapResource = await this.loadMap(id)
      return mapResource?.mapData || null
    } catch (_error) {
      // Map not found or failed to load
      return null
    }
  }

  /**
   * Get a sprite set resource instance by ID
   * @param id Sprite set ID
   * @returns Sprite set resource or null if not found
   */
  async getSpriteSet(id: string): Promise<SpriteSetResource | null> {
    return this.spriteSetResources.get(id) || null
  }

  /**
   * Follow the project's list of sprite sets after somebody changed it: load
   * the new ones, forget the ones that are gone, and give every loaded map
   * those it names. Answers whether anything is different now.
   */
  async syncSpriteSets(): Promise<boolean> {
    const refs = this.data.spriteSets ?? []
    const listed = new Set(refs.map(({ id }) => id))
    const gone = [...this.spriteSetResources.keys()].filter((id) => !listed.has(id))
    for (const id of gone) this.spriteSetResources.delete(id)
    const loaded = await Promise.all(
      refs.filter(({ id }) => !this.spriteSetResources.has(id)).map((ref) => this.loadLateSpriteSet(ref)),
    )
    const attached = [...this.mapResources.values()].map((map) => map.takeSpriteSets())
    return gone.length > 0 || loaded.includes(true) || attached.includes(true)
  }

  /**
   * A sheet as the device has it that leads a run, with its `picture` as a `data:` URL; `null` = it came
   * without one. It is in no file here and the list of the project stays as it is: only this run draws from it.
   */
  async takeSheet(id: string, data: SpriteSetData, picture: string | null): Promise<void> {
    const known = this.spriteSetResources.get(id)
    if (known) {
      await known.takeOver(data, picture)
      return
    }
    const set = new SpriteSetResource('', { headless: this.headless, inlineData: pictured(data, picture) })
    await set.load()
    this.spriteSetResources.set(id, set)
    for (const map of this.mapResources.values()) map.takeSpriteSets()
  }

  /** One that does not load costs its own pictures only, not the open map. */
  private async loadLateSpriteSet(ref: SpriteSetReference): Promise<boolean> {
    const { id } = ref
    let set: SpriteSetResource
    try {
      set = await this.loadSpriteSet(ref)
    } catch (error) {
      this.logger.warn(`Failed to load sprite set ${id}: ${error}`)
      this.unreadSheets.add(id)
      return false
    }
    this.unreadSheets.delete(id)
    // Taken out again while it loaded.
    if (!this.data.spriteSets.some((ref) => ref.id === id)) return false
    this.spriteSetResources.set(id, set)
    return true
  }

  /** The sprite sets nothing can be drawn from: the picture did not load, or the sheet could not be read. */
  missingPictures(): MissingPicture[] {
    const pictures = [...this.spriteSetResources].flatMap(([spriteSetId, { pictureMissing, data }]) => {
      if (!pictureMissing) return []
      const path = data.image?.path ?? ''
      return [{ spriteSetId, name: data.name || spriteSetId, file: path.startsWith('data:') ? '' : getFilename(path) }]
    })
    // Its name went with the file, so the id has to do.
    const sheets = this.missingSheets().map(({ id, path }) => ({ spriteSetId: id, name: id, file: getFilename(path) }))
    return [...pictures, ...sheets]
  }

  /** The project's sheets, and those only a map still names, that opened without some of their pictures or buildings. */
  unreadOnSheets(): UnreadOnSheet[] {
    const onMaps = [...this.mapResources.values()].flatMap((map) => [...map.getAllSpriteSetResources()])
    return [...new Map([...onMaps, ...this.spriteSetResources])].flatMap(([spriteSetId, { data }]) => {
      const [pieces, buildings] = [unreadPiecesOf(data), unreadBuildingsOf(data)]
      if (pieces.length + buildings.length === 0) return []
      return [{ spriteSetId, name: data.name || spriteSetId, pieces, buildings }]
    })
  }

  /** The project's sheets, and those only a map still names, that could not be read. */
  private missingSheets(): SpriteSetReference[] {
    const listed = (this.data?.spriteSets ?? []).filter(
      ({ id }) => this.unreadSheets.has(id) && !this.spriteSetResources.has(id),
    )
    const onMaps = [...this.mapResources.values()].flatMap((map) => map.missingSheets())
    return [...new Map([...listed, ...onMaps].map((ref) => [ref.id, ref])).values()]
  }

  /** The maps that could not be read. The project keeps naming them, and their files stay as they are. */
  missingMaps(): MissingMap[] {
    return (this.data?.maps ?? [])
      .filter(({ id }) => this.unreadMaps.has(id))
      .map(({ id, name, path }) => ({ mapId: id, name: name || id, file: getFilename(path) }))
  }

  /** Load every missing picture and sheet again. Answers whether at least one is back. */
  async retryMissingPictures(): Promise<boolean> {
    const missing = [...this.spriteSetResources.values()].filter((set) => set.pictureMissing)
    const pictures = await Promise.all(missing.map((set) => set.retryPicture()))
    const listed = (this.data?.spriteSets ?? []).filter(({ id }) => this.unreadSheets.has(id))
    const sheets = await Promise.all(listed.map((ref) => this.loadLateSpriteSet(ref)))
    const maps = [...this.mapResources.values()]
    for (const map of maps) map.takeSpriteSets()
    const onMaps = await Promise.all(maps.map((map) => map.retryMissingSheets()))
    return [...pictures, ...sheets, ...onMaps].includes(true)
  }

  /**
   * Resolve a path relative to the base directory
   * @param path Path to resolve
   * @returns Resolved absolute path
   */
  resolvePath(path: string): string {
    if (path.startsWith('/')) {
      return path
    }
    return joinPaths(this.baseDir, path)
  }

  /**
   * Get the path to the game project file
   */
  get path(): string {
    return joinPaths(this.baseDir, this.filename)
  }

  /**
   * Debug information about the loaded game project
   */
  debugInfo(): void {
    this.logger.debug('====== Game Project Debug Info ======')
    this.logger.debug(`Project: ${this.data.name} (ID: ${this.data.id})`)
    this.logger.debug(`Version: ${this.data.version}`)
    this.logger.debug(`Maps: ${this.mapResources.size}/${this.data.maps.length} loaded`)
    this.logger.debug(`Sprite Sets: ${this.spriteSetResources.size}/${this.data.spriteSets.length} loaded`)
    this.logger.debug('======================================')
  }
}
