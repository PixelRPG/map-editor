/** Drawing a picture from the form of an item. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** The whole game is opened for each. */
const LIMIT = 40_000
const RED = '#d2504f'
const BLUE = '#3a6fb0'

export default async () => {
  await describe(
    'drawing a picture for an item',
    async () => {
      const probe = isGjs ? await import('./draw-picture.probe.ts') : null
      if (!probe?.hasDisplay()) {
        await it.skip('needs GJS + a display: drawing a picture for an item')
        return
      }

      await it(
        'gives the item that picture, and puts all of them on one sheet',
        async () => {
          const { looks, sheet } = await probe.drawTwice()
          expect(looks).toStrictEqual([
            { set: 'own-drawings', sprite: 0 },
            { set: 'own-drawings', sprite: 1 },
          ])
          expect(sheet).toStrictEqual({ name: 'Own drawings', sprites: 2, size: 16 })
        },
        LIMIT,
      )

      await it(
        'takes a size, a name and a place from whoever asks',
        async () => {
          expect(await probe.drawFor('Child')).toStrictEqual({
            isNamed: true,
            kept: ['16x32'],
            isThere: true,
            isNothingElseNew: true,
          })
        },
        LIMIT,
      )

      await it(
        'takes several pictures at once, and keeps each until it is finished',
        async () => {
          expect(await probe.dress()).toStrictEqual({
            isAsked: false,
            areBootsEmpty: true,
            kept: [['as it was', 'drawn', 'as it was']],
            isGone: true,
          })
        },
        LIMIT,
      )

      await it(
        'lets one draw clothes for a hero from the form of the item, go on with them, and wipe them',
        async () => {
          expect(await probe.drawApron()).toStrictEqual({
            wornBefore: 'child-apron',
            others: 2,
            offer: 'Draw it yourself',
            name: 'Thick apron (Child)',
            sheet: { kind: 'clothes', name: 'Thick apron (Child)', size: [16, 16] },
            isThere: true,
            isSideEmpty: true,
            roles: [
              ['idle-down', 'idle-up'],
              ['idle-down', 'idle-up', 'idle-left'],
            ],
            isSameSheet: true,
            newSheets: 1,
            afterWiping: null,
            areOthersLeftAlone: true,
          })
        },
        LIMIT,
      )

      await it(
        'asks where, when somebody else wears the same clothes',
        async () => {
          expect(await probe.drawSharedApron()).toStrictEqual({
            body: 'These clothes are worn by: Child, Child with curls.',
            isSameSheet: true,
            isShownAnew: true,
            newSheets: 1,
            friendWears: true,
            shared: [RED, null],
            own: [RED, RED],
          })
        },
        LIMIT,
      )

      await it(
        'copies clothes with the last stroke, also while the pictures in memory have not followed',
        async () => {
          const { shared, own } = await probe.drawSharedApron({ isSlow: true })
          expect([shared, own]).toStrictEqual([
            [RED, null],
            [RED, RED],
          ])
        },
        LIMIT,
      )

      await it(
        'has the last stroke in all that begins right after it: the colours, the ground, a new thing',
        async () => {
          const colour = '#d818c8'
          expect(await probe.beginRightAfterAStroke(colour)).toStrictEqual({
            isColourOffered: true,
            ground: colour,
            isChestSeen: true,
          })
        },
        LIMIT,
      )

      await it(
        'keeps nothing of what was drawn in a form that is cancelled',
        async () => {
          expect(await probe.closeAfterDrawing('cancel')).toStrictEqual({
            areBothThere: true,
            whileOnTheMap: null,
            left: [],
            isWorn: false,
            canComeBack: ['second'],
          })
        },
        LIMIT,
      )

      await it(
        'keeps of what was drawn in a form only what the item is saved with',
        async () => {
          expect(await probe.closeAfterDrawing('save')).toStrictEqual({
            areBothThere: true,
            whileOnTheMap: null,
            left: ['second'],
            isWorn: true,
            canComeBack: [],
          })
        },
        LIMIT,
      )

      await it(
        'keeps it while the form waits for a tap on the map',
        async () => {
          expect(await probe.closeAfterDrawing('map')).toStrictEqual({
            areBothThere: true,
            whileOnTheMap: ['first', 'second'],
            left: [],
            isWorn: false,
            canComeBack: ['second'],
          })
        },
        LIMIT,
      )

      await it(
        'leaves nothing behind when nothing is drawn, and begins with what was not finished',
        async () => {
          expect(await probe.comeBack()).toStrictEqual({
            leftNothing: true,
            isBack: true,
            isEmptyBelow: true,
            isGone: true,
          })
        },
        LIMIT,
      )

      await it(
        'draws on the picture an item has, at once and beside a friend, and takes back only its own',
        async () => {
          expect(await probe.drawOnItem()).toStrictEqual({
            isNoted: true,
            during: [RED, null, BLUE],
            drawn: [RED, RED, BLUE],
            undone: [null, null, BLUE],
            isPageAsTheGame: true,
            isInChooser: true,
            canDrawOnFigure: false,
            areCreditsSame: true,
          })
        },
        LIMIT,
      )

      await it(
        'asks where, when something else shows the picture, and gives this one its own if that is meant',
        async () => {
          expect(await probe.drawWhere()).toStrictEqual({
            body: 'This picture is in the game 2 times.',
            isCopy: true,
            names: 'Cup',
            both: [RED, null],
            own: [RED, RED],
          })
        },
        LIMIT,
      )

      await it(
        'opens no page and gives no picture away for a place that went while one was asked, and has what a friend drew',
        async () => {
          expect(await probe.drawWhileItGoesOn()).toStrictEqual({
            goneWhileAsked: [['no page'], ['no page']],
            goneWhileCopied: ['copied', 'no page'],
            stays: ['copied', 'taken', 'page null, drawn: false'],
            drawnWhileAsked: [`page ${RED}, drawn: false`],
          })
        },
        LIMIT,
      )

      await it(
        'draws on a tile of a map there alone, among what is really around it',
        async () => {
          expect(await probe.drawOnTile()).toStrictEqual({
            there: [96, 96],
            sideBySide: [96, 96],
            isLeftAlone: true,
            isAlone: true,
            isGrassKept: true,
            isCopy: true,
          })
        },
        LIMIT,
      )

      await it(
        'draws on a whole tree, over the borders of its tiles, and changes the tiles that stand there',
        async () => {
          const seen = await probe.drawOnTree()
          expect(seen.whole).toStrictEqual({ size: '32x48', isPart: false, note: 'Only here' })
          expect(seen.laid.map((words) => words.split(' ').slice(1).join(' ')).sort()).toStrictEqual(
            ['14,0 0', '15,0 1', '14,1 8', '15,1 9', '14,2 16', '15,2 17'].sort(),
          )
          expect(new Set(seen.laid.map((words) => words.split(' ')[0])).size).toBe(2)
          expect(seen.stroke).toStrictEqual([RED, RED])
          expect(seen.part).toStrictEqual({ size: '32x48', isPart: true, note: 'Only here, a part of it' })
          expect(seen.isPartLaid).toBe(4)
          expect(seen.pieces?.map(({ col, row, columns, rows }) => [col, row, columns, rows])).toStrictEqual([
            [0, 0, 2, 3],
            [2, 0, 2, 3],
          ])
          expect(seen.alone).toStrictEqual({ size: '16x16', isPart: false, note: 'Only here' })
          // The tile alone got its copy on the same sheet.
          expect(seen.gone).toBe(10)
        },
        LIMIT,
      )

      await it(
        'draws on a figure of the Library, in all of its steps, and says once that a step has no room',
        async () => {
          expect(await probe.drawOnFigure()).toStrictEqual({
            inSteps: [RED, RED, RED],
            isWalkingWithIt: [true, true],
            quiet: null,
            top: [RED],
            said: 'The steps have no room up there.',
            saidAgain: null,
            undone: false,
            isStepAlone: true,
            isMirrored: [RED, RED],
            isNoted: true,
          })
        },
        LIMIT,
      )

      await it(
        'draws a new picture of one tile or of four to paint with, and keeps both',
        async () => {
          expect(await probe.drawForMap()).toStrictEqual({
            sizes: ['16x16', '32x16', '16x32', '32x32'],
            kept: [{ spriteSetId: 'own-pieces', spriteIds: [0, 1, 8, 9], columns: 2 }],
            pieces: [{ col: 0, row: 0, columns: 2, rows: 2, above: 1 }],
            solid: [9],
            small: 1,
          })
        },
        LIMIT,
      )
    },
    17 * LIMIT,
  )
}
