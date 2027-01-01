import { fillPlaceholders } from '@pixelrpg/gjs/placeholders'
import { gettext as _, ngettext } from 'gettext'

import type { CheckupFact } from '../../services/game-checkup.model.ts'
import type { WaitsFact } from '../../services/reach/end-finding.ts'
import { nameList } from '../name-list.ts'
import { usageTitle } from './usage-title.ts'

/**
 * The Checkup group's wording — the other half of
 * `services/game-checkup.model.ts`, which emits FACTS and leaves every
 * sentence to this file. The model stays string-free so a unit test can
 * state what it found without pulling gettext in; the list of the
 * Game page puts them into rows, and an assistant reads them as they are.
 *
 * Each sentence is a literal in `_()` that is filled afterwards, not a
 * template literal: the extractor has to see the msgid. More than one
 * value goes in with `fillPlaceholders`, so that a map name with a `%s`
 * in it does not swallow the next one.
 */

/** Title + one-line explanation for one finding. */
export interface CheckupRowText {
  readonly title: string
  readonly subtitle: string
}

function lostRef({ ref, refId }: Extract<CheckupFact, { kind: 'task-lost-ref' }>): string {
  const isOpen = refId === ''
  switch (ref) {
    case 'flag':
      return isOpen
        ? _('It does not say yet what the game remembers.')
        : _('The game does not know “%s” any more.').replace('%s', () => refId)
    case 'item':
      return isOpen ? _('No item is picked yet.') : _('There is no item “%s” any more.').replace('%s', () => refId)
    case 'person':
      return isOpen ? _('Nobody is picked yet.') : _('This person is gone. Pick somebody else.')
    case 'task':
      return isOpen ? _('No task is picked yet.') : _('This task is gone. Pick another one.')
    case 'question':
      return isOpen ? _('No answer is picked yet.') : _('This question or this answer is gone. Pick another one.')
  }
}

function walledIn({ walled, mapName }: Extract<CheckupFact, { kind: 'walled-in' }>): CheckupRowText {
  const on = (text: string) => text.replace('%s', () => mapName)
  switch (walled) {
    case 'around':
      return {
        title: _('The hero cannot get to “%s”'),
        subtitle: on(_('On %s. There are walls all around it. Take one of them away.')),
      }
    case 'under':
      return {
        title: _('The hero cannot get to “%s”'),
        subtitle: on(_('On %s. It is on a wall, and the hero has to walk onto it.')),
      }
    case 'behind':
      return {
        title: _('The hero cannot get through “%s”'),
        subtitle: on(_('On %s. There is a wall behind it, also when it is open.')),
      }
  }
}

/** Why nobody gets to the end, in two sentences: what is in the way, and what that means for the hero. */
function noEnd(fact: Extract<CheckupFact, { kind: 'no-end' }>): string {
  switch (fact.why) {
    case 'wall':
      // Translators: %1$s is somebody or something on a map, %2$s is that map.
      return fillPlaceholders(
        _('It ends at “%1$s” on %2$s. The hero cannot get there: something is in the way.'),
        fact.name,
        fact.mapName,
      )
    case 'door':
      // Translators: %1$s is a map, %2$s is a door on the map %3$s.
      return fillPlaceholders(
        _('It ends on %1$s. The hero cannot get to “%2$s” on %3$s, which leads there.'),
        fact.endMapName,
        fact.name,
        fact.mapName,
      )
    case 'no-way':
      // Translators: %1$s and %2$s are maps.
      return fillPlaceholders(
        _('It ends on %1$s, and nothing leads there. The hero gets as far as %2$s.'),
        fact.endMapName,
        fact.lastMapName,
      )
    case 'waits':
      return waitsInVain(fact)
  }
}

/** Where the gate is, why nobody gets through it, and what to do. */
function heldGateWords(fact: Extract<CheckupFact, { kind: 'held-gate' }>): string {
  if (fact.why === 'elsewhere') {
    return _('They are on different maps, and all who share a screen go through a door together. Let it stay open.')
  }
  if (fact.why === 'too-far') {
    return _('On %s. Two at one screen cannot go so far apart. Put them closer together.').replace(
      '%s',
      () => fact.mapName,
    )
  }
  if (fact.players === 1) {
    return _('On %s. One alone cannot do both. Let more play under Rules, or let it stay open.').replace(
      '%s',
      () => fact.mapName,
    )
  }
  // Translators: %1$s is a map, %2$s how many it takes, %3$s how many can play. Both are 2 or more.
  return _('On %1$s. It takes %2$s, and your game is for %3$s.')
    .replace('%2$s', String(fact.needs))
    .replace('%3$s', String(fact.players))
    .replace('%1$s', () => fact.mapName)
}

/** Two sentences: who waits for what, and why that never comes. */
function waitsInVain(fact: WaitsFact): string {
  const { ownerKind, ownerName } = fact.asker
  const asker = ownerKind === 'thing' ? _('“%s”').replace('%s', () => ownerName) : usageTitle(fact.asker)
  return `${fillPlaceholders(waitsFor(fact), asker, fact.name, fact.answer ?? '')} ${whoGives(fact)}`
}

function waitsFor({ waitsFor }: WaitsFact): string {
  switch (waitsFor) {
    case 'item':
      // Translators: %1$s is a gate or a person, with quotes around it; %2$s is an item.
      return _('%1$s asks for “%2$s”.')
    case 'flag':
      // Translators: %1$s is a gate or a person, with quotes around it; %2$s is something the game remembers, like “Bridge is up”.
      return _('%1$s waits until the game remembers “%2$s”.')
    case 'talked-to':
      // Translators: %1$s is a gate or a person, with quotes around it; %2$s is a person.
      return _('%1$s waits until the hero has talked to “%2$s”.')
    case 'comes-along':
      // Translators: %1$s is a gate or a person, with quotes around it; %2$s is a person.
      return _('%1$s waits until “%2$s” comes along.')
    case 'answered':
      // Translators: %1$s is a gate or a person, with quotes around it; %2$s is a question and %3$s the answer to it.
      return _('%1$s waits until the hero has answered “%2$s” with “%3$s”.')
  }
}

function whoGives({ giver, waitsFor, giverName }: WaitsFact): string {
  if (giver === 'behind') {
    if (waitsFor === 'item' && giverName) {
      // Translators: %s is a person or a thing that has an item.
      return _('But “%s” has it, and the hero only gets there after that.').replace('%s', () => giverName)
    }
    return _('But the hero only gets to that afterwards.')
  }
  if (giver === 'apart') {
    if (waitsFor === 'item' && giverName) {
      // Translators: %s is a person or a thing that has an item.
      return _('“%s” has it, and the hero cannot get there.').replace('%s', () => giverName)
    }
    return _('But the hero cannot get to where that happens.')
  }
  return waitsFor === 'item' ? _('Nobody in the game gives it.') : _('But that never happens in the game.')
}

const countText = (text: string, count: number): string => text.replace('%d', String(count))

/** The button that takes off what the Library has no more: once for all maps. */
export function takeOffWords({ count, others }: Extract<CheckupFact, { kind: 'things-gone' }>): string {
  if (others > 0) return _('Take them off the maps')
  return count === 1 ? _('Take it off the map') : _('Take them off the map')
}

/** The sentence pair one finding reads as. */
export function checkupRowText(fact: CheckupFact): CheckupRowText {
  switch (fact.kind) {
    case 'ready':
      return {
        title: _('Ready to play'),
        subtitle: _('Everything a game needs is here.'),
      }
    case 'no-hero':
      // With no character at all there is nothing to pick, so the
      // sentence asks for the step that actually comes first.
      return fact.characterCount === 0
        ? { title: _('No hero yet'), subtitle: _('Make a character for the player to be.') }
        : { title: _('No hero yet'), subtitle: _('Say which character the player is.') }
    case 'no-start-map':
      return fact.mapCount === 0
        ? { title: _('No map yet'), subtitle: _('Make a map for the game to start on.') }
        : { title: _('No start map'), subtitle: _('Choose which map the game opens on.') }
    case 'door-goes-nowhere': {
      const title =
        fact.doorLabel.length > 0
          ? _('“%s” goes nowhere').replace('%s', () => fact.doorLabel)
          : _('A door goes nowhere')
      return { title, subtitle: _('On %s. Give it a map to lead to.').replace('%s', () => fact.mapName) }
    }
    case 'more-doors':
      return {
        title: ngettext('%d more door goes nowhere', '%d more doors go nowhere', fact.count).replace(
          '%d',
          String(fact.count),
        ),
        subtitle: _('Give each a map to lead to.'),
      }
    case 'picture-missing': {
      const kept = fact.file
        ? _('Its file is “%s”. What you build with it is kept.').replace('%s', () => fact.file)
        : _('What you build with it is kept.')
      const places = fact.mapNames.length > 0 && _('You see gaps on %s.').replace('%s', () => nameList(fact.mapNames))
      return {
        title: _('The picture “%s” did not load').replace('%s', () => fact.name),
        subtitle: places ? `${places} ${kept}` : kept,
      }
    }
    case 'pieces-unread': {
      const places = fact.places.map((place) =>
        'number' in place
          ? // Translators: %d counts the pictures in the file of a tileset.
            _('Number %d in the file').replace('%d', String(place.number))
          : _('Column %d, row %d').replace('%d', String(place.column)).replace('%d', String(place.row)),
      )
      return {
        // Translators: a picture made of several tiles; %s is the tileset it is in.
        title: ngettext('%d picture in “%s” did not open', '%d pictures in “%s” did not open', fact.places.length)
          .replace('%d', String(fact.places.length))
          .replace('%s', () => fact.name),
        subtitle: `${places.join(' · ')}. ${_('The rest is fine. Say again which tiles are one picture.')}`,
      }
    }
    case 'buildings-unread': {
      const kept = _('Nothing was deleted, it is still in the file. What stands on your maps is fine.')
      return {
        // Translators: a building to pull to any size, like a house; %s is the tileset it is made of.
        title: ngettext('%d building of “%s” did not open', '%d buildings of “%s” did not open', fact.count)
          .replace('%d', String(fact.count))
          .replace('%s', () => fact.name),
        subtitle: fact.names.length > 0 ? `${nameList(fact.names)}. ${kept}` : kept,
      }
    }
    case 'map-missing':
      return {
        title: _('The map “%s” did not open').replace('%s', () => fact.name),
        subtitle: _('Its file “%s” is missing, broken or from a newer app. The rest of your game is fine.').replace(
          '%s',
          () => fact.file,
        ),
      }
    case 'entries-unread': {
      const kept = _('Nothing was deleted. It is still in the file of your game.')
      return {
        title: ngettext(
          '%d thing in this game did not open',
          '%d things in this game did not open',
          fact.count,
        ).replace('%d', String(fact.count)),
        subtitle: fact.names.length > 0 ? `${nameList(fact.names)}. ${kept}` : kept,
      }
    }
    case 'map-parts-unread': {
      const kept = _('It may be from a newer app. Nothing was deleted, it is still in the file.')
      return {
        // Translators: %s is a map.
        title: ngettext('%d thing on “%s” did not open', '%d things on “%s” did not open', fact.count)
          .replace('%d', String(fact.count))
          .replace('%s', () => fact.mapName),
        subtitle: fact.names.length > 0 ? `${nameList(fact.names)}. ${kept}` : kept,
      }
    }
    case 'hard-to-read':
      return {
        title: _('The text is hard to read'),
        subtitle: _('Its colours are too much like the window behind it.'),
      }
    case 'hero-cannot-fight':
      return {
        title: _('Your hero cannot fight yet'),
        subtitle: _('Fighting is on, but your hero has nothing to hit with.'),
      }
    case 'hero-holds-nothing':
      return {
        title: _('Your hero cannot fight yet'),
        subtitle: _('Your hero only hits with something in the hand, and nobody in the game gives such a thing.'),
      }
    case 'player-cannot-fight':
      return {
        title: _('%s cannot fight yet').replace('%s', () => fact.name),
        subtitle: _('Fighting is on, but player %d has nothing to hit with.').replace('%d', () => `${fact.player}`),
      }
    case 'old-bridges':
      return {
        title: _('Your bridges and stairs are walls'),
        subtitle: _('Your hero cannot walk on them, nor through an open door.'),
      }
    case 'half-enemy':
      return {
        title:
          fact.others === 0
            ? _('“%s” cannot be beaten').replace('%s', () => fact.name)
            : ngettext('“%s” and %d more cannot be beaten', '“%s” and %d more cannot be beaten', fact.others)
                .replace('%d', String(fact.others))
                .replace('%s', () => fact.name),
        subtitle: _('Hits take no hearts away, however often your hero strikes.'),
      }
    case 'half-enemy-here': {
      const how = _('Take “Enemy” away there and add it again.')
      return {
        title: _('“%s” cannot be beaten').replace('%s', () => fact.name),
        subtitle: `${_('On the map “%s”.').replace('%s', () => fact.mapName)} ${how}`,
      }
    }
    case 'silent':
      return {
        title:
          fact.others === 0
            ? _('“%s” says and does nothing in the game').replace('%s', () => fact.name)
            : ngettext(
                '“%s” and %d more say and do nothing in the game',
                '“%s” and %d more say and do nothing in the game',
                fact.others,
              )
                .replace('%d', String(fact.others))
                .replace('%s', () => fact.name),
        subtitle: _('There are words or actions, but nothing starts them.'),
      }
    case 'silent-here': {
      const how = _('Press “Fix” on its page.')
      return {
        title: _('“%s” says and does nothing in the game').replace('%s', () => fact.name),
        subtitle: `${_('On the map “%s”.').replace('%s', () => fact.mapName)} ${how}`,
      }
    }
    case 'out-of-reach': {
      const { name, mapName, others } = fact
      return {
        title:
          others === 0
            ? // Translators: %s is a person, a sign or a chest on a map, with water or walls all around.
              _('Nobody gets to “%s”').replace('%s', () => name)
            : ngettext('Nobody gets to “%s” and %d more', 'Nobody gets to “%s” and %d more', others)
                .replace('%d', String(others))
                .replace('%s', () => name),
        subtitle: `${_('On the map “%s”.').replace('%s', () => mapName)} ${_('There are walls or water all around. Paint a way there, or choose another place.')}`,
      }
    }
    case 'on-wall': {
      const { name, mapName, others } = fact
      return {
        title:
          others === 0
            ? // Translators: %s is something to pick up, or a plate to step on.
              _('Nobody can step on “%s”').replace('%s', () => name)
            : ngettext('Nobody can step on “%s” and %d more', 'Nobody can step on “%s” and %d more', others)
                .replace('%d', String(others))
                .replace('%s', () => name),
        subtitle: `${_('On the map “%s”.').replace('%s', () => mapName)} ${_('It lies on a wall or in water. Move it to where your hero can walk.')}`,
      }
    }
    case 'beyond-map': {
      const what = _('Nobody gets there. Put it on the map, or delete it.')
      const more = ngettext('%d more thing is like that.', '%d more things are like that.', fact.others)
      const where = _('On the map “%s”.').replace('%s', () => fact.mapName)
      return {
        title: _('“%s” is beyond the edge of the map').replace('%s', () => fact.name),
        subtitle: `${where} ${fact.others > 0 ? `${what} ${countText(more, fact.others)}` : what}`,
      }
    }
    case 'seen-at-start': {
      const { name, mapName, others } = fact
      return {
        title:
          others === 0
            ? _('“%s” sees your hero right at the start').replace('%s', () => name)
            : ngettext(
                '“%s” and %d more see your hero right at the start',
                '“%s” and %d more see your hero right at the start',
                others,
              )
                .replace('%d', String(others))
                .replace('%s', () => name),
        subtitle: `${_('On the map “%s”.').replace('%s', () => mapName)} ${_('Put it further away, so there is time to look around first.')}`,
      }
    }
    case 'without-words': {
      const { name, mapName, others } = fact
      return {
        title:
          others === 0
            ? _('“%s” has nothing to say').replace('%s', () => name)
            : ngettext('“%s” and %d more have nothing to say', '“%s” and %d more have nothing to say', others)
                .replace('%d', String(others))
                .replace('%s', () => name),
        subtitle: `${_('On the map “%s”.').replace('%s', () => mapName)} ${_('Nothing happens when your hero talks to them. Write some words.')}`,
      }
    }
    case 'empty-line': {
      const { name, mapName, others } = fact
      return {
        title:
          others === 0
            ? _('“%s” has an empty line').replace('%s', () => name)
            : ngettext('“%s” and %d more have an empty line', '“%s” and %d more have an empty line', others)
                .replace('%d', String(others))
                .replace('%s', () => name),
        subtitle: `${_('On the map “%s”.').replace('%s', () => mapName)} ${_('Nothing is said there. Write some words.')}`,
      }
    }
    case 'never-lifted': {
      const { name, mapName, others } = fact
      return {
        title:
          others === 0
            ? _('Nobody can lift “%s”').replace('%s', () => name)
            : ngettext('Nobody can lift “%s” and %d more', 'Nobody can lift “%s” and %d more', others)
                .replace('%d', String(others))
                .replace('%s', () => name),
        subtitle: `${_('On the map “%s”.').replace('%s', () => mapName)} ${_('The button already does something else there.')}`,
      }
    }
    case 'gold-in-vain': {
      const { name, mapName, others } = fact
      return {
        title:
          others === 0
            ? _('“%s” wants coins, but there are none').replace('%s', () => name)
            : ngettext(
                '“%s” and %d more want coins, but there are none',
                '“%s” and %d more want coins, but there are none',
                others,
              )
                .replace('%d', String(others))
                .replace('%s', () => name),
        subtitle: `${_('On the map “%s”.').replace('%s', () => mapName)} ${_('Give your hero some with the action “Change coins”.')}`,
      }
    }
    case 'asks-for-gold': {
      const what = _('Give your hero some with the action “Change coins”.')
      const more = ngettext('%d more place is like that.', '%d more places are like that.', fact.others)
      return {
        // Translators: %s is the name of a thing, a scene or a task that asks whether the player has enough coins.
        title: _('%s: it waits for coins, but there are none').replace('%s', () => usageTitle(fact.owner)),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'system-off': {
      const { firstUser, others } = fact
      const users =
        others === 0
          ? _('“%s” uses it.').replace('%s', () => firstUser)
          : // Translators: %s is the name of a thing, a task or a map; %d counts how many more of any kind.
            ngettext('“%s” and %d more use it.', '“%s” and %d more use it.', others)
              .replace('%d', String(others))
              .replace('%s', () => firstUser)
      return {
        // Translators: %s is a part of the game from the Rules page, like Friends or Fighting.
        title: _('“%s” is switched off').replace('%s', () => _(fact.label)),
        subtitle: `${users} ${_('The game skips that part.')}`,
      }
    }
    case 'enemy-unseen':
      return {
        title: ngettext('%d enemy has no picture', '%d enemies have no picture', fact.count).replace(
          '%d',
          String(fact.count),
        ),
        subtitle: ngettext(
          'It hurts, but nobody can see it in the game.',
          'They hurt, but nobody can see them in the game.',
          fact.count,
        ),
      }
    case 'person-unseen':
      return {
        title: ngettext('%d person has no picture', '%d people have no picture', fact.count).replace(
          '%d',
          String(fact.count),
        ),
        subtitle: _('Nobody can see them in the game.'),
      }
    case 'picture-gone': {
      const what = _('Somebody deleted the picture or its tileset. Choose another one there.')
      const more = ngettext('%d more place is like that.', '%d more places are like that.', fact.others)
      const { ownerKind, ownerName } = fact.owner
      // Of an item it is the picture in the bag, and not what using it does.
      const name = ownerKind === 'item' ? ownerName : usageTitle(fact.owner)
      return {
        // Translators: %s is the name of a thing, an item or a scene.
        title: _('%s: a picture in it is gone').replace('%s', () => name),
        subtitle: fact.others > 0 ? `${what} ${countText(more, fact.others)}` : what,
      }
    }
    case 'task-lost-ref':
      return {
        // Translators: a task is something there is to do in the game; %s is its title.
        title: (fact.refId === ''
          ? // Translators: %s is the title of a task in which something still has to be chosen.
            _('The task “%s” is waiting for your choice')
          : // Translators: a task is something there is to do in the game; %s is its title.
            _('The task “%s” asks for something that is gone')
        ).replace('%s', () => fact.title),
        subtitle: lostRef(fact),
      }
    case 'task-never-done':
      return {
        // Translators: a task is something there is to do in the game; %s is its title.
        title: _('Nobody can finish the task “%s”').replace('%s', () => fact.title),
        subtitle:
          fact.itemNobodyGives === undefined
            ? _('Nothing in the game ticks it off yet. Choose when it is done.')
            : // Translators: %s is an item of the game, like a letter or a key.
              _('It needs “%s”, and nobody in the game gives that.').replace('%s', () => fact.itemNobodyGives ?? ''),
      }
    case 'more-tasks-never-done':
      return {
        title: countText(
          ngettext('%d more task that nobody can finish', '%d more tasks that nobody can finish', fact.count),
          fact.count,
        ),
        subtitle: _('Choose for each when it is done.'),
      }
    case 'more-items-nobody-gives':
      return {
        // Translators: about items of the game, like a letter or a key.
        title: countText(ngettext('Nobody gives %d more item', 'Nobody gives %d more items', fact.count), fact.count),
        subtitle: _('Somebody asks for each of them. Let somebody give it, or put it on a map.'),
      }
    case 'more-too-few-keys':
      return {
        // Translators: about items of the game that a gate uses up, like a key.
        title: countText(
          ngettext('There are not enough of %d more item', 'There are not enough of %d more items', fact.count),
          fact.count,
        ),
        subtitle: _('More gates and doors use it up than your game has.'),
      }
    case 'item-nobody-gives': {
      const what = fillPlaceholders(
        // Translators: the first %s is a person or a thing of the game, the second one an item, like a letter or a key.
        _('%s asks for “%s”. Let somebody give it, or put it on a map.'),
        usageTitle(fact.asker),
        fact.itemName,
      )
      const more = ngettext('%d more place is like that.', '%d more places are like that.', fact.others)
      return {
        // Translators: %s is an item of the game, like a letter or a key.
        title: _('Nobody gives “%s”').replace('%s', () => fact.itemName),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'too-few-keys':
      return {
        // Translators: %s is an item of the game, like a key.
        title: _('There are not enough of “%s”').replace('%s', () => fact.itemName),
        subtitle: fillPlaceholders(
          // Translators: %1$s and %2$s are numbers, %3$s is the title of a step, “Your hero gives an item away”.
          _(
            '%1$s gates and doors each use it up, and your game has only %2$s. Put one more on a map, or take “%3$s” out of a gate.',
          ),
          String(fact.gates),
          String(fact.count),
          _('Your hero gives an item away'),
        ),
      }
    case 'things-gone': {
      const what = _('Nobody sees that in the game. What you deleted you can bring back in the Library.')
      const more = ngettext('%d more map is like that.', '%d more maps are like that.', fact.others)
      const title = ngettext(
        '%d thing on “%s” is no longer in the Library',
        '%d things on “%s” are no longer in the Library',
        fact.count,
      )
      return {
        title: countText(title, fact.count).replace('%s', () => fact.mapName),
        subtitle: fact.others > 0 ? `${what} ${countText(more, fact.others)}` : what,
      }
    }
    case 'tiles-gone': {
      const what = _('The game shows nothing there. Paint something else over it.')
      const more = ngettext('%d more map is like that.', '%d more maps are like that.', fact.others)
      const title = ngettext(
        'The picture of %d tile on “%s” is gone',
        'The pictures of %d tiles on “%s” are gone',
        fact.count,
      )
      return {
        title: countText(title, fact.count).replace('%s', () => fact.mapName),
        subtitle: fact.others > 0 ? `${what} ${countText(more, fact.others)}` : what,
      }
    }
    case 'ground-holes': {
      const what = _('It is black there in the game. If you do not want that, paint over it.')
      const more = ngettext('%d more map is like that.', '%d more maps are like that.', fact.others)
      return {
        title: ngettext('%d hole in the ground of “%s”', '%d holes in the ground of “%s”', fact.count)
          .replace('%d', String(fact.count))
          .replace('%s', () => fact.mapName),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'texts-missing':
      return {
        // Translators: %s is a language, like English; %d counts texts of the game.
        title: ngettext('%s: %d text is missing', '%s: %d texts are missing', fact.count)
          .replace('%d', String(fact.count))
          .replace('%s', () => fact.label),
        subtitle: _('The game shows another language there.'),
      }
    case 'unfinished': {
      const what = _('Something in it is still to be chosen. The game skips that part.')
      const more = ngettext('%d more thing is like that.', '%d more things are like that.', fact.others)
      return {
        title: _('“%s” is not finished yet').replace('%s', () => fact.name),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'round-and-round':
      return {
        title: (fact.certain
          ? _('“%s” sends the hero round and round')
          : _('“%s” may send the hero round and round')
        ).replace('%s', () => fact.name),
        subtitle: (fact.certain
          ? _('On %s. It starts by itself and goes to the same map, where it starts again.')
          : _('On %s. It starts by itself and can go to the same map, where it starts again.')
        ).replace('%s', () => fact.mapName),
      }
    case 'asks-for-nobody': {
      const what = _('Pick somebody else there.')
      const more = ngettext('%d more place is like that.', '%d more places are like that.', fact.others)
      return {
        title: _('%s: it asks for somebody who is gone').replace('%s', () => usageTitle(fact.owner)),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'asks-for-absent': {
      const what = _('Put them on a map, or pick somebody else there.')
      const more = ngettext('%d more place is like that.', '%d more places are like that.', fact.others)
      return {
        title: _('%s: it waits for somebody who is on no map').replace('%s', () => usageTitle(fact.owner)),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'waits-in-vain': {
      // Translators: %s is something the game remembers, like “Bridge is up”.
      const what = fact.isChanged
        ? _(
            'Steps in the game change “%s”, but never to what is asked for there. Change a step, or ask for something else.',
          )
        : _('No step in the game remembers “%s”. Add one that does, or pick something else there.')
      const more = ngettext('%d more place is like that.', '%d more places are like that.', fact.others)
      const subtitle = what.replace('%s', () => fact.flagName)
      return {
        title: _('%s: it waits for something that never happens').replace('%s', () => usageTitle(fact.owner)),
        subtitle: fact.others > 0 ? `${subtitle} ${more.replace('%d', String(fact.others))}` : subtitle,
      }
    }
    case 'leads-beyond': {
      const what = _('The hero would be gone there. Choose again where it leads.')
      const more = ngettext('%d more place is like that.', '%d more places are like that.', fact.others)
      return {
        title: _('%s: it leads beyond the edge of a map').replace('%s', () => usageTitle(fact.owner)),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'asks-for-too-many': {
      const what =
        fact.players === 1
          ? _('Your game is for one. Ask for something else there, or let more play under Rules.')
          : _('Your game is for %d. Change the number there, or let more play under Rules.').replace(
              '%d',
              String(fact.players),
            )
      const more = ngettext('%d more place is like that.', '%d more places are like that.', fact.others)
      return {
        // Translators: %s is the name of a thing, a scene or a task, %d how many people play together, 2 or more.
        title: _('%s: it waits until %d play')
          .replace('%d', String(fact.atLeast))
          .replace('%s', () => usageTitle(fact.owner)),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'asks-for-gone-task': {
      const what = _('Pick another task there.')
      const more = ngettext('%d more place is like that.', '%d more places are like that.', fact.others)
      return {
        title: _('%s: it asks for a task that is gone').replace('%s', () => usageTitle(fact.owner)),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'asks-for-gone-answer': {
      const what = _('Pick another question or another answer there.')
      const more = ngettext('%d more place is like that.', '%d more places are like that.', fact.others)
      return {
        title: _('%s: it asks for an answer that is gone').replace('%s', () => usageTitle(fact.owner)),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'needs-gone-thing': {
      const what = _('A step in it needs something that was removed. The game skips that step.')
      const more = ngettext('%d more place is like that.', '%d more places are like that.', fact.others)
      return {
        title: _('%s: something it needs is gone').replace('%s', () => usageTitle(fact.owner)),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'never-happens': {
      const what = _('Something stands behind the step that takes the hero away or ends the game.')
      const more = ngettext('%d more list is like that.', '%d more lists are like that.', fact.others)
      return {
        title: _('%s: a part of it never happens').replace('%s', () => usageTitle(fact.owner)),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'never-its-turn': {
      const what = _('Something further up asks for the same and always comes first. Put this one above it.')
      const more = ngettext('%d more list is like that.', '%d more lists are like that.', fact.others)
      return {
        title: _('%s: a part of it never happens').replace('%s', () => usageTitle(fact.owner)),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'two-starts':
      return {
        title: _('%s has more than one start').replace('%s', () => fact.mapName),
        subtitle: _('Your hero uses only one of them. Delete the other one.'),
      }
    case 'no-stops':
      return {
        title: _('“%s” has no round to walk yet').replace('%s', () => fact.name),
        subtitle: _('On %s. Draw its round on the map.').replace('%s', () => fact.mapName),
      }
    case 'more-no-stops':
      return {
        title: ngettext('%d more has no round to walk yet', '%d more have no round to walk yet', fact.count).replace(
          '%d',
          String(fact.count),
        ),
        subtitle: _('They stand still until you draw it.'),
      }
    case 'arrives-in-wall': {
      const what = (
        fact.isForEver
          ? _('On %s. The hero cannot get out there. Choose again where it leads.')
          : _('On %s. The hero stands in it until you walk out. Choose again where it leads.')
      ).replace('%s', () => fact.mapName)
      const more = ngettext('%d more door is like that.', '%d more doors are like that.', fact.others)
      return {
        title: _('“%s” puts the hero into a wall').replace('%s', () => fact.name),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'starts-in-wall':
      return {
        title: _('The hero begins in a wall'),
        subtitle: (fact.isForEver
          ? _('On %s. The hero cannot get out there. Move the start.')
          : _('On %s. The hero stands in it until you walk out. Move the start.')
        ).replace('%s', () => fact.mapName),
      }
    case 'start-shut-in':
      return {
        title: _('The hero does not get away from the start'),
        subtitle: (fact.isOfDoors
          ? _('Something is in the way of all that leads away from %s. Move the start, or make a way.')
          : _('Something is in the way of all there is on %s. Move the start, or make a way.')
        ).replace('%s', () => fact.mapName),
      }
    case 'walled-in': {
      const { title, subtitle } = walledIn(fact)
      const more = ngettext('%d more thing is like that.', '%d more things are like that.', fact.others)
      return {
        title: title.replace('%s', () => fact.name),
        subtitle: fact.others > 0 ? `${subtitle} ${more.replace('%d', String(fact.others))}` : subtitle,
      }
    }
    case 'no-end':
      return { title: _('Nobody can finish the game'), subtitle: noEnd(fact) }
    case 'no-end-yet':
      return {
        title: _('Your game has no end yet'),
        // Translators: %s is the title of a step, “The game ends”.
        subtitle: _(
          'You can play it all the same. Once somebody does “%s”, this page checks the way there, too.',
        ).replace('%s', () => _('The game ends')),
      }
    case 'stays-shut':
      return {
        // Translators: %1$s is a gate or a door, %2$s is the map it is on.
        title: fillPlaceholders(_('“%1$s” on %2$s never opens'), fact.name, fact.mapName),
        subtitle: waitsInVain(fact.waits),
      }
    case 'takes-nowhere':
      return {
        // Translators: %1$s is a person or a thing with a step “Go to another place”, %2$s is the map it is on.
        title: fillPlaceholders(_('“%1$s” on %2$s never takes the hero to another place'), fact.name, fact.mapName),
        subtitle: waitsInVain(fact.waits),
      }
    case 'held-gate': {
      const more = ngettext('%d more thing is like that.', '%d more things are like that.', fact.others)
      const what = heldGateWords(fact)
      return {
        title:
          fact.why === 'too-far'
            ? // Translators: %1$s is a gate or a door, %2$s is the plate one stands on to open it.
              fillPlaceholders(_('“%1$s” is too far from “%2$s”'), fact.gateName, fact.plateName)
            : // Translators: %1$s is a gate or a door, %2$s is the plate one stands on to open it.
              fillPlaceholders(_('“%1$s” is only open while somebody stands on “%2$s”'), fact.gateName, fact.plateName),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'alone-no-end':
      return {
        title: _('Whoever plays alone does not get to the end'),
        subtitle: fillPlaceholders(
          // Translators: %2$s is a gate or a person, %1$s how many have to play together, 2 or more.
          _('It takes %1$s who play together to get past “%2$s”.'),
          String(fact.needs),
          fact.name,
        ),
      }
    case 'gone-too-early': {
      // Translators: %1$s is a map, %2$s is a person or a thing.
      const byOther = _('On %1$s. “%2$s” can send them away before that, and nobody else gives it.')
      const what =
        fact.sender === undefined
          ? _('On %s. They go away for good, also without giving it. Let them go only after that.').replace(
              '%s',
              () => fact.mapName,
            )
          : fillPlaceholders(byOther, fact.mapName, fact.sender)
      const more = ngettext('%d more thing is like that.', '%d more things are like that.', fact.others)
      return {
        // Translators: %1$s is a person or a thing, %2$s is an item they give.
        title: fillPlaceholders(_('“%1$s” has “%2$s” and may be gone too early'), fact.name, fact.itemName),
        subtitle: fact.others > 0 ? `${what} ${more.replace('%d', String(fact.others))}` : what,
      }
    }
    case 'map-unreachable':
      return {
        title: _('Nothing leads to %s').replace('%s', () => fact.mapName),
        subtitle: _('No door goes there, so the hero cannot reach it.'),
      }
    case 'maps-apart':
      return {
        title: ngettext(
          'Nothing leads to %s and %d more map from the start',
          'Nothing leads to %s and %d more maps from the start',
          fact.others,
        )
          .replace('%d', String(fact.others))
          .replace('%s', () => fact.mapName),
        subtitle: _('Their doors only lead to each other. Put a door to one of them on a map your hero gets to.'),
      }
    case 'more-unreachable':
      return {
        title: ngettext('%d more map has no way in', '%d more maps have no way in', fact.count).replace(
          '%d',
          String(fact.count),
        ),
        subtitle: _('No door goes there, so the hero cannot reach them.'),
      }
    case 'left-to-do':
      return { title: leftTitle(fact), subtitle: '' }
  }
}

function leftTitle({ what, count }: Extract<CheckupFact, { kind: 'left-to-do' }>): string {
  const words = () => {
    switch (what) {
      case 'mute-person':
        return ngettext('%d person says and does nothing', '%d people say and do nothing', count)
      case 'empty-map':
        return ngettext('Nothing stands on %d map', 'Nothing stands on %d maps', count)
      case 'item':
        return ngettext('%d item is not used', '%d items are not used', count)
      case 'sound':
        return ngettext('%d sound is not used', '%d sounds are not used', count)
      case 'scene':
        return ngettext('%d scene is not used', '%d scenes are not used', count)
      case 'flag':
        // Translators: the game remembers it, like "The gate is open", and no part of the game sets it or asks for it.
        return ngettext('%d thing it remembers is not used', '%d things it remembers are not used', count)
      case 'meant-so':
        // Translators: things somebody said "That is meant so" about.
        return ngettext('%d is meant so', '%d are meant so', count)
    }
  }
  return words().replace('%d', String(count))
}
