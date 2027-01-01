import {
  type Animation,
  ImageFiltering,
  ImageSource,
  ImageSourceAttributeConstants,
  ImageWrapping,
  Logger,
  type Sprite,
  type SpriteSheet,
} from 'excalibur'
import { SpriteSetFormat } from '../format/SpriteSetFormat'
import { ReadySteps } from '../services/ready-steps.ts'
import { hasTransparency } from '../services/sheet-pixels.ts'
import type { SheetPoints, SpriteSetData, SpriteSetResourceOptions } from '../types'
import { loadTextFile, toFetchUrl } from '../utils'
import { sameJsonValue } from '../utils/json-edit.ts'
import { isShrunk, shownCellSize } from '../utils/sprite-set.utils.ts'
import { extractDirectoryPath, getFilename, isAbsoluteOrUrl, joinPaths } from '../utils/url'
import { readingProjectFile } from './project-file.error.ts'
import { createAnimations, createSprites, createSpriteSheet, withMovement } from './spriteset-graphics.ts'

/** Pixel art keeps its hard pixels; a picture that stands smaller than it was drawn is blended. */
const filteringOf = (data: SpriteSetData) => (isShrunk(data) ? ImageFiltering.Blended : ImageFiltering.Pixel)

const movementsOf = ({ sprites }: Pick<SpriteSetData, 'sprites'>) =>
  sprites.flatMap(({ id, moves }) => (moves ? [{ id, moves }] : []))

/** `data` with its picture inside; without one it counts as missing, and no file here is taken for it. */
export function pictured(data: SpriteSetData, picture: string | null): SpriteSetData {
  return data.image ? { ...data, image: { ...data.image, path: picture ?? '' } } : data
}

/**
 * Resource class for loading custom SpriteSet format into Excalibur
 */
export class SpriteSetResource {
  /**
   * The loaded sprite set data
   */
  data!: SpriteSetData

  /**
   * Configuration options
   */
  private readonly headless: boolean = false
  private readonly basePath: string = ''
  private readonly filename: string = ''
  private readonly inlineData?: SpriteSetData

  /**
   * Resource data
   */
  private imageLoaders: Map<string, ImageSource> = new Map()
  private spriteSetData!: SpriteSetData

  /**
   * Processed sprite data
   */
  public sprites: Record<number, Sprite> = {}
  public animations: Record<string, Animation> = {}
  public spriteSheets: Map<string, SpriteSheet> = new Map()

  // Logger for debugging
  private logger = Logger.getInstance()

  constructor(path: string, options?: SpriteSetResourceOptions) {
    this.headless = options?.headless ?? this.headless
    this.basePath = extractDirectoryPath(path)
    this.filename = getFilename(path)
    this.inlineData = options?.inlineData
  }

  /**
   * Get the path to the sprite set file
   */
  get path(): string {
    return joinPaths(this.basePath, this.filename)
  }

  /**
   * Loads the images for the sprite set
   */
  private async loadImages(data: SpriteSetData): Promise<Map<string, ImageSource>> {
    const imageLoaders = new Map<string, ImageSource>()

    if (data.image) {
      // `data:` URLs (a picture inside the descriptor) skip `joinPaths` — that helper splits on `/` and
      // collapses double-slashes via `normalizePath`, which corrupts
      // the base64 payload. http(s) URLs and `file://` URLs are also
      // already-fully-qualified, so we let `loadImage` handle them
      // as-is. Only relative paths go through `joinPaths` for
      // basePath resolution.
      const imagePath = isAbsoluteOrUrl(data.image.path) ? data.image.path : joinPaths(this.basePath, data.image.path)
      try {
        const imageLoader = await this.loadImage(imagePath, filteringOf(data))
        imageLoaders.set(data.image.id, imageLoader)
      } catch (error) {
        this.logger.error(`Failed to load image ${data.image.id} from: ${imagePath}`, error)
      }
    } else {
      this.logger.warn('SpriteSet has no image defined')
    }

    return imageLoaders
  }

  /**
   * Loads a single image
   */
  private async loadImage(imagePath: string, filtering: ImageFiltering): Promise<ImageSource> {
    // Check if the path is valid
    if (!imagePath) {
      throw new Error('Invalid image path: path is empty')
    }

    // Excalibur's ImageSource fetches the URL as-is; normalize POSIX absolute
    // paths to `file://` so GJS fetch accepts them (and does not treat them
    // as origin-relative against the CWD).
    const imageLoader = new ImageSource(toFetchUrl(imagePath), {
      filtering,
      // Ensure proper wrapping
      wrapping: ImageWrapping.Clamp,
    })

    try {
      // Load the image
      await imageLoader.load()

      // Check if the image was loaded successfully
      if (imageLoader.isLoaded) {
        return imageLoader
      } else {
        throw new Error(`Image loaded but isLoaded returned false: ${imagePath}`)
      }
    } catch (error) {
      this.logger.error(`Failed to load image from: ${imagePath}`, error)
      throw error
    }
  }

  async load(): Promise<SpriteSetData> {
    try {
      // Inline-data mode: a set that is in no file skips the JSON load entirely and feeds
      // pre-built data into the same downstream pipeline. The
      // `image.path` is typically a `data:` URL, which `toFetchUrl`
      // passes through unchanged so `ImageSource` can fetch it.
      if (this.inlineData) {
        this.spriteSetData = this.inlineData
        this.data = this.spriteSetData
      } else {
        // Load the sprite set data
        const spriteSetPath = joinPaths(this.basePath, this.filename)
        this.spriteSetData = await readingProjectFile(spriteSetPath, async () =>
          SpriteSetFormat.open(await loadTextFile(spriteSetPath)),
        )
        this.data = this.spriteSetData
      }

      await this.loadGraphics(this.spriteSetData)

      return this.spriteSetData
    } catch (error) {
      this.logger.error(`Failed to load sprite set: ${error}`)
      throw error
    }
  }

  /** Load the picture and cut `data`'s sprites and animations out of it. */
  private async loadGraphics(data: SpriteSetData): Promise<void> {
    this.imageLoaders = await this.loadImages(data)
    this.cutOut(data)
  }

  private cutOut(data: SpriteSetData): void {
    for (const [imageId, imageSource] of this.imageLoaders) {
      this.spriteSheets.set(imageId, createSpriteSheet(imageSource, data))
    }
    const still = createSprites(data, this.spriteSheets)
    this.animations = createAnimations(data, still)
    this.sprites = withMovement(data, still, this.readySteps)
    this.movements = movementsOf(data)
  }

  /** Kept while the picture is read again: then only what somebody drew on is worked out anew. */
  private readonly readySteps = new ReadySteps()

  get isLoaded(): boolean {
    return !!this.data
  }

  /** The picture did not load: the set still names its tiles, but none of them can be drawn. */
  get pictureMissing(): boolean {
    const image = this.data?.image
    return !!image && !this.imageLoaders.has(image.id)
  }

  /**
   * Load a missing picture again, into this same object: every map holds
   * a reference to it. Answers whether the picture is there now.
   */
  async retryPicture(): Promise<boolean> {
    if (this.pictureMissing) await this.loadGraphics(this.data)
    return !this.pictureMissing
  }

  private readings = 0

  /**
   * The file of the sheet was written anew, and there may be more pictures in
   * it: read it again, into this same object. What is there is drawn until
   * then. `latest` answers what the sheet says; it is asked again once the file
   * is read, for somebody may have changed the sheet meanwhile. Answers whether
   * anything changed.
   */
  async takePictures(latest: () => SpriteSetData = () => this.data): Promise<boolean> {
    const reading = ++this.readings
    const { image } = this.data
    const data = latest()
    const images = await this.loadImages(image ? { ...data, image } : data)
    // Read once more meanwhile: that one knows better.
    if (reading !== this.readings || images.size === 0) return false
    const now = latest()
    const next = image ? { ...now, image } : now
    this.data = this.spriteSetData = next
    this.imageLoaders = images
    this.cutOut(next)
    return true
  }

  /** The whole sheet as another device has it, into this same object, with the `picture` that came with it. */
  async takeOver(data: SpriteSetData, picture: string | null): Promise<void> {
    const reading = ++this.readings
    const next = pictured(data, picture ?? this.data.image?.path ?? null)
    const images = await this.loadImages(next)
    if (reading !== this.readings) return
    this.data = this.spriteSetData = next
    if (images.size > 0) this.imageLoaders = images
    this.cutOut(next)
  }

  /**
   * Somebody chose how large the pictures stand while this set was loaded:
   * everything cut out of them follows. Answers whether anything did.
   */
  takeSize(worldHeight: number | undefined): boolean {
    if (this.data.worldHeight === worldHeight) return false
    const filtering = filteringOf(this.data)
    this.data = this.spriteSetData = { ...this.data, worldHeight }
    const { width, height } = shownCellSize(this.data)
    const frames = Object.values(this.animations).flatMap((animation) => animation.frames.map(({ graphic }) => graphic))
    const cells = [...this.spriteSheets.values()].flatMap(({ sprites }) => sprites)
    for (const graphic of new Set([...cells, ...Object.values(this.sprites), ...frames])) {
      if (!graphic) continue
      graphic.width = width
      graphic.height = height
    }
    if (filteringOf(this.data) !== filtering) this.filterAgain()
    return true
  }

  /** What the pictures in {@link sprites} move by: `data` can have come from the host already, and nobody cut it out. */
  private movements: unknown = []

  /** Somebody let a picture move, or stand still again, while this set was loaded. Answers whether anything changed. */
  takeMovement(sprites: SpriteSetData['sprites']): boolean {
    if (sameJsonValue(this.movements, movementsOf({ sprites }))) return false
    const moves = new Map(sprites.map((sprite) => [sprite.id, sprite.moves]))
    this.data = this.spriteSetData = {
      ...this.data,
      sprites: this.data.sprites.map(({ moves: _was, ...sprite }) => {
        const now = moves.get(sprite.id)
        return now ? { ...sprite, moves: now } : sprite
      }),
    }
    this.cutOut(this.data)
    return true
  }

  /** Somebody put a hand or a head right while this set was loaded. Answers whether anything changed. */
  takePoints(points: SheetPoints | undefined): boolean {
    if (sameJsonValue(this.data.points, points)) return false
    this.data = this.spriteSetData = { ...this.data, points }
    return true
  }

  /** The graphics card keeps a picture the way it first got it, so it is sent there once more. */
  private filterAgain(): void {
    for (const image of this.imageLoaders.values()) {
      image.filtering = filteringOf(this.data)
      if (!image.isLoaded) continue
      image.data.setAttribute(ImageSourceAttributeConstants.Filtering, image.filtering)
      image.data.setAttribute(ImageSourceAttributeConstants.ForceUpload, 'true')
    }
  }

  /**
   * Get a specific sprite by ID
   * @param id Sprite ID
   * @returns Excalibur Sprite object or undefined if not found
   */
  getSprite(id: number): Sprite | undefined {
    return this.sprites[id]
  }

  /**
   * Whether something shows through the sprite's picture. `false` when the
   * picture is not there to look at.
   */
  hasHoles(id: number): boolean {
    const sprite = this.sprites[id]
    if (!sprite?.image?.isLoaded) return false
    const { x, y, width, height } = sprite.sourceView
    return hasTransparency(sprite.image.image, { x, y, width, height })
  }

  /**
   * Get a loaded ImageSource by its image ID.
   * Useful for platform-specific subclasses that need to extract native
   * image data (e.g. GdkPixbuf from gjsify's HTMLImageElement polyfill).
   */
  getImageSource(imageId: string): ImageSource | undefined {
    return this.imageLoaders.get(imageId)
  }
}
