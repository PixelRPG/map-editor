import GObject from '@girs/gobject-2.0'
import { BUILT_IN_COMPONENT_SPECS } from '@pixelrpg/engine'
import { type StoryMeta, type StoryModule, StoryWidget } from '@gjsify/storybook'
import { GdkSpriteSetResource } from '../../sprite'
import { ComponentInspector } from './component-inspector'

const SHEETS: Record<string, string> = {
  roguelike: '../../games/blank-starter/spritesets/roguelike.json',
  'people-child': '../../games/blank-starter/spritesets/people-child.json',
}

/** Showcase: the "Picture" row of a thing's appearance, and its picker dialog. */
export class PictureRowStory extends StoryWidget {
  static {
    GObject.registerClass({ GTypeName: 'PictureRowStory' }, PictureRowStory)
  }

  constructor() {
    super({ story: 'Picture', args: {}, meta: PictureRowStory.getMetadata() })
  }

  static getMetadata(): StoryMeta {
    return {
      title: 'Editor/Picture Row',
      description: 'The appearance of a thing as a picture: tap the row to choose another one from a whole sheet.',
      component: ComponentInspector.$gtype,
      controls: [],
    }
  }

  initialize(): void {
    const inspector = new ComponentInspector()
    inspector.setRefOptions({
      appearances: [
        { value: 'roguelike', label: 'Roguelike' },
        { value: 'people-child', label: 'Child' },
      ],
      pictureSheet: (id) => GdkSpriteSetResource.fromPath(SHEETS[id]),
    })
    inspector.setSpec(BUILT_IN_COMPONENT_SPECS.visual)
    inspector.setData({ type: 'visual', spriteSetId: 'roguelike', spriteId: 19 })
    this.addContent(inspector)
  }

  updateArgs(): void {}
}

GObject.type_ensure(PictureRowStory.$gtype)

export const PictureRowStories: StoryModule = { stories: [PictureRowStory] }
