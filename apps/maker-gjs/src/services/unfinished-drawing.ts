import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import type { Picture, Size } from '@pixelrpg/drawing'
import { pixelsOf, pngOf, textureOf } from '@pixelrpg/gjs'

import { deleteFile, fileExists, readBinaryFile, writeBinaryFile } from './file-io.ts'
import { KeptGames } from './kept-games.ts'

/**
 * The picture somebody is drawing, kept beside the game after each stroke. So it
 * is still there when the app goes away in the middle of it; the page begins with
 * it the next time. Gone as soon as the picture is in the game. One that is drawn for
 * something certain comes back only there.
 */
export class UnfinishedDrawing {
  private file: string | null = null
  private readonly name: string

  constructor(
    private readonly projectPath: string,
    /** What it is drawn for, in ids and names; nothing for any picture. */
    purpose: readonly string[] = [],
    private readonly kept = new KeptGames(),
  ) {
    const mark = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, JSON.stringify(purpose), -1)
    this.name = purpose.length > 0 ? `drawing-${mark?.slice(0, 16)}.png` : 'drawing.png'
  }

  /** What was left behind, if it is of this size; without one whatever there is. */
  read(size?: Size): Picture | null {
    try {
      const file = this.find()
      const bytes = file && readBinaryFile(file)
      const picture = bytes ? pixelsOf(Gdk.Texture.new_from_bytes(new GLib.Bytes(bytes))) : null
      const isMeant = !size || (picture?.width === size.width && picture.height === size.height)
      return isMeant ? picture : null
    } catch (error) {
      console.warn('[UnfinishedDrawing] Could not read the drawing:', error)
      return null
    }
  }

  /** What was written along with it, `''` without anything. */
  get note(): string {
    const file = this.find()
    const bytes = file && fileExists(noteOf(file)) && readBinaryFile(noteOf(file))
    return bytes ? new TextDecoder().decode(bytes) : ''
  }

  /**
   * Never in the way of drawing: a full disk is said when the picture goes into the game.
   * `note` is what a picture cannot say of itself.
   */
  write(picture: Picture | null, note = ''): void {
    if (!picture) {
      this.forget()
      return
    }
    try {
      this.file ??= this.place()
      const png = this.file ? pngOf(textureOf(picture)) : undefined
      if (!this.file || !png) return
      if (note) writeBinaryFile(noteOf(this.file), new TextEncoder().encode(note))
      writeBinaryFile(this.file, png)
    } catch (error) {
      console.warn('[UnfinishedDrawing] Could not keep the drawing:', error)
    }
  }

  /** The page begins again with one that was finished, unless another was begun since. */
  putBack(picture: Picture | null, note = ''): void {
    if (!this.find()) this.write(picture, note)
  }

  forget(): void {
    const file = this.find()
    if (file) for (const one of [file, noteOf(file)]) deleteFile(one)
    this.file = null
  }

  /** The file, when there is one. */
  private find(): string | null {
    const dir = this.kept.find(this.projectPath)
    const file = dir && GLib.build_filenamev([dir, this.name])
    return file && fileExists(file) ? file : null
  }

  private place(): string | null {
    const dir = this.kept.claim(this.projectPath)
    return dir && GLib.build_filenamev([dir, this.name])
  }
}

const noteOf = (file: string): string => `${file}.txt`
