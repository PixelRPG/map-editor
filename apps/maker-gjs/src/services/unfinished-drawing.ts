import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import type { Picture, Size } from '@pixelrpg/drawing'
import { pixelsOf, pngOf, textureOf } from '@pixelrpg/gjs'

import { deleteFile, fileExists, readBinaryFile, writeBinaryFile } from './file-io.ts'
import { KeptGames } from './kept-games.ts'

const FILE = 'drawing.png'

/**
 * The picture somebody is drawing, kept beside the game after each stroke. So it
 * is still there when the app goes away in the middle of it; the page begins with
 * it the next time. Gone as soon as the picture is in the game.
 */
export class UnfinishedDrawing {
  private file: string | null = null

  constructor(
    private readonly projectPath: string,
    private readonly kept = new KeptGames(),
  ) {}

  /** What was left behind, if it is of this size. */
  read({ width, height }: Size): Picture | null {
    try {
      const file = this.find()
      const bytes = file && readBinaryFile(file)
      const picture = bytes ? pixelsOf(Gdk.Texture.new_from_bytes(new GLib.Bytes(bytes))) : null
      return picture?.width === width && picture.height === height ? picture : null
    } catch (error) {
      console.warn('[UnfinishedDrawing] Could not read the drawing:', error)
      return null
    }
  }

  /** Never in the way of drawing: a full disk is said when the picture goes into the game. */
  write(picture: Picture | null): void {
    if (!picture) {
      this.forget()
      return
    }
    try {
      this.file ??= this.place()
      const png = this.file ? pngOf(textureOf(picture)) : undefined
      if (this.file && png) writeBinaryFile(this.file, png)
    } catch (error) {
      console.warn('[UnfinishedDrawing] Could not keep the drawing:', error)
    }
  }

  forget(): void {
    const file = this.find()
    if (file) deleteFile(file)
    this.file = null
  }

  /** The file, when there is one. */
  private find(): string | null {
    const dir = this.kept.find(this.projectPath)
    const file = dir && GLib.build_filenamev([dir, FILE])
    return file && fileExists(file) ? file : null
  }

  private place(): string | null {
    const dir = this.kept.claim(this.projectPath)
    return dir && GLib.build_filenamev([dir, FILE])
  }
}
