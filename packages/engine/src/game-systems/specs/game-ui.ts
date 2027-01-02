import { EndingSystem } from '../../systems/ending.system.ts'
import { GameOverSystem } from '../../systems/game-over.system.ts'
import { MenuSystem } from '../../systems/menu.system.ts'
import { MomentSaveSystem } from '../../systems/moment-save.system.ts'
import { OtherDevicesSystem } from '../../systems/other-devices.system.ts'
import { PlayAlongSystem } from '../../systems/play-along.system.ts'
import { PLAYER_NEWS_SLOT, PlayerNewsSystem } from '../../systems/player-news.system.ts'
import { SaveMenuSystem } from '../../systems/save-menu.system.ts'
import { SAVE_NEWS_SLOT, SaveNewsSystem } from '../../systems/save-news.system.ts'
import { SaveSystem } from '../../systems/save.system.ts'
import { TitleSystem } from '../../systems/title.system.ts'
import { WhoIsElsewhereSystem } from '../../systems/who-is-elsewhere.system.ts'
import { type LocalizedText, nameText, textLanguages } from '../../types/data/index.ts'
import type { GameSystemRuntimeContext, GameSystemSpec } from '../game-system-spec.ts'
import { GAME_UI, mostPlayers } from '../how-many-players.ts'
import { N_ } from '../../utils/i18n.ts'

/**
 * `game-ui` — the game's own screens: pages of rows a player picks from. The
 * pause is the first of them.
 *
 * Base (no switch): there is no game without a way to stop and go on. After
 * `core`, so a menu hears the input of the same frame.
 */
export const gameUiGameSystem: GameSystemSpec = {
  id: GAME_UI,
  editor: {
    label: N_('Game menus'),
    kidLabel: N_('Pausing the game and going on'),
    icon: 'open-menu-symbolic',
    base: true,
  },
  components: [],
  reads: { actions: ['save-game', 'end-game'] },
  hud: [
    { id: SAVE_NEWS_SLOT, kind: 'line', news: true, anchor: 'top', order: 12 },
    { id: PLAYER_NEWS_SLOT, kind: 'line', news: true, anchor: 'top', order: 13, forSeveral: true },
  ],
  runtime: (ctx) => [
    // Before the menu, which hears the same press: whoever comes in picks no row with it.
    ...(mostPlayers(ctx.config.players) > 1
      ? [
          new WhoIsElsewhereSystem(),
          new PlayAlongSystem(ctx.events, mostPlayers(ctx.config.players), ctx.localPlayerId, ctx.saves?.mapTitle),
          new OtherDevicesSystem(ctx.events),
          new PlayerNewsSystem(
            ctx.events,
            ctx.items,
            ctx.languages,
            ctx.locale,
            ctx.localPlayerId,
            ctx.saves?.mapTitle,
          ),
        ]
      : []),
    new MenuSystem(ctx.events, ctx.languages, ctx.locale, {
      pages: () => ctx.pausePages,
      items: ctx.items,
      library: ctx.entityLibrary,
      sprite: ctx.sprite,
      sounds: ctx.sounds,
      tasks: ctx.tasks,
      localPlayerId: ctx.localPlayerId,
      heroName: () => heroNameOf(ctx),
      saves: ctx.saves,
    }),
    new SaveMenuSystem(ctx.events, ctx.languages, ctx.locale, ctx.saves, ctx.localPlayerId),
    new TitleSystem(ctx.events, ctx.saves, {
      languages: ctx.languages,
      sounds: ctx.sounds,
      pages: () => ctx.pausePages,
      credits: ctx.credits,
    }),
    new GameOverSystem(ctx.events, ctx.saves, ctx.languages),
    new EndingSystem(ctx.events, ctx.saves?.title, ctx.credits, ctx.items, ctx.languages, ctx.locale),
    new SaveSystem(ctx.events, ctx.mapResource, ctx.componentRegistry, ctx.localPlayerId, ctx.saves),
    new SaveNewsSystem(ctx.events, ctx.languages, ctx.locale),
    ...(ctx.saves ? [new MomentSaveSystem(ctx.events, ctx.mapResource, ctx.localPlayerId)] : []),
  ],
}

function heroNameOf(ctx: GameSystemRuntimeContext): LocalizedText | undefined {
  const hero = ctx.heroFigure?.(1).character
  if (!hero) return undefined
  return nameText(ctx.entityLibrary.find(({ id }) => id === hero.id) ?? hero, textLanguages(ctx))
}
