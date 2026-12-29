import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { ControlType, type StoryArgs, type StoryMeta, type StoryModule, StoryWidget } from '@gjsify/storybook'
import type { CharacterAnimation } from '@pixelrpg/engine'

import { GdkSpriteSetResource } from '../../sprite'
import { AddAnimationDialog } from './add-animation-dialog'
import { SequenceStrip } from './sequence-strip'

const SHEET = '../../games/blank-starter/spritesets/people-child.json'
const WALK: CharacterAnimation = {
  id: 'walk-down',
  frames: [
    { spriteId: 4, duration: 100 },
    { spriteId: 3, duration: 400 },
    { spriteId: 5, duration: 200 },
    { spriteId: 3, duration: 600 },
  ],
}

/** Showcase: the strip with unequal times, and the whole editor behind a button. */
export class SequenceStripStory extends StoryWidget {
  private _strip: SequenceStrip | null = null

  static {
    GObject.registerClass({ GTypeName: 'SequenceStripStory' }, SequenceStripStory)
  }

  constructor() {
    super({ story: 'Strip', args: { selected: 1, playing: 2, full: false }, meta: SequenceStripStory.getMetadata() })
  }

  static getMetadata(): StoryMeta {
    return {
      title: 'Cast/Animation Editor',
      description:
        'The pictures of an animation: longer ones are wider, one is selected, one is on screen. The button opens the whole editor.',
      component: SequenceStrip.$gtype,
      controls: [
        {
          name: 'selected',
          label: 'Selected picture',
          type: ControlType.RANGE,
          min: 0,
          max: 3,
          step: 1,
          defaultValue: 1,
        },
        {
          name: 'playing',
          label: 'Playing picture',
          type: ControlType.RANGE,
          min: 0,
          max: 3,
          step: 1,
          defaultValue: 2,
        },
        { name: 'full', label: 'Open in Full view', type: ControlType.BOOLEAN },
      ],
    }
  }

  initialize(): void {
    const strip = new SequenceStrip()
    strip.set_spacing(4)
    strip.set_halign(Gtk.Align.CENTER)
    strip.connect('picture-selected', (_s: SequenceStrip, index: number) => strip.select(index))
    this._strip = strip
    const open = new Gtk.Button({ label: 'Open the editor', halign: Gtk.Align.CENTER, cssClasses: ['pill'] })
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 24 })
    // Scrolls sideways as in the editor, which also keeps the pictures at their own height.
    box.append(
      new Gtk.ScrolledWindow({
        child: strip,
        hscrollbarPolicy: Gtk.PolicyType.AUTOMATIC,
        vscrollbarPolicy: Gtk.PolicyType.NEVER,
        propagateNaturalWidth: true,
      }),
    )
    box.append(open)
    this.addContent(box)
    void GdkSpriteSetResource.fromPath(SHEET).then((sheet) => {
      strip.setSpriteSet(sheet)
      strip.setFrames(WALK.frames)
      this.updateArgs(this.args)
      open.connect('clicked', () => {
        const dialog = new AddAnimationDialog()
        dialog.fullView = this.args.full === true
        dialog.setContext({ id: 'hero', name: 'Hero', kind: 'hero', spriteSetId: 'people-child' }, sheet, WALK)
        dialog.present(this)
      })
    })
  }

  updateArgs(_args: StoryArgs): void {
    this._strip?.select(this.args.selected as number)
    this._strip?.setPlaying(this.args.playing as number)
  }
}

GObject.type_ensure(SequenceStripStory.$gtype)

export const SequenceStripStories: StoryModule = { stories: [SequenceStripStory] }
