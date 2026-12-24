/**
 * The pictures of the built-in skins, kept as text so a change to one can be
 * read in a diff. Every row below is one row of the sheet described in
 * `skin-sheet.ts`, a blank between two pieces. A letter is one of the colours
 * given below it, a dot is transparent.
 *
 * Drawn for PixelRPG, released under CC0 1.0: `assets/skins/LICENSE.txt`.
 */
export interface SkinArt {
  readonly pieces: readonly string[]
  readonly icons: readonly string[]
  readonly pieceColours: Readonly<Record<string, string>>
  readonly iconColours: Readonly<Record<string, string>>
}

/**
 * heart, heart-empty, coin, key, attack, action, pause, more, done. One set of
 * shapes, so a player learns them once. The empty heart is dark inside: it
 * stands on the map itself, which would show through a mere outline.
 */
const ICONS = [
  '................ ................ ................ ................ ............oooo .....oo......... ................ ................ ................',
  '..oooo....oooo.. ..oooo....oooo.. .....oooooo..... ................ ...........olwwo ....ollo........ ................ ................ ................',
  '.orrrro..orrrro. .owwwwo..owwwwo. ...oollllyyoo... ................ ..........olwwgo ....olwo........ ..ooooo..ooooo.. ................ .............oo.',
  'orllrrroorrrrrro owoooowoowoooowo ..ollyyyyyyyYo.. ..ooooo......... .........olwwgo. ....olwo........ ..olwgo..olwgo.. oooooooooooooooo ............olwo',
  'orlrrrrrrrrrrrRo owooooowwooooowo ..olyyyYYyyyYo.. .olyyyyo........ ........olwwgo.. ....olwooo...... ..olwgo..olwgo.. ollllllllllllllo ...........olwgo',
  'orlrrrrrrrrrrrRo owoooooooooooowo .olyyyYllYyyyYo. olyoooyyoooooooo .......olwwgo... ....olwowwoo.... ..olwgo..olwgo.. .owwwwwwwwwwwwo. ..........olwgo.',
  'orrrrrrrrrrrrrRo owoooooooooooowo .olyyYllyyYyyYo. oyyo.oyyllllllyo .oo...olwwgo.... ....olwowwowwo.. ..olwgo..olwgo.. ..owwwwwwwwwwo.. .oo......olwgo..',
  'orrrrrrrrrrrrRRo owoooooooooooowo .olyYllyyyyYyYo. oyyo.oyyyyyyyyYo oyyo.olwwgo..... .oo.olwowwowwoo. ..olwgo..olwgo.. ...owwwwwwwwo... olwo....olwgo...',
  '.orrrrrrrrrrRRo. .owoooooooooowo. .olyYlyyyyyYyYo. oyyo.oyyoooyoyYo .oyyoowwgo...... owwoolwwwwwwowwo ..olwgo..olwgo.. ....owwwwwwo.... owwgo..olwgo....',
  '..orrrrrrrrRRo.. ..owoooooooowo.. .olyyYyyyyYyyYo. oyyoooyYo.oyoyYo ..oyyowgo....... owwwolwwwwwwwwwo ..olwgo..olwgo.. .....owwwwo..... .owwgoolwgo.....',
  '...orrrrrrRRo... ...owoooooowo... .oyyyyYyyYyyyYo. .oyyyyYo..oYooYo ...oyyoo........ .owwwwwwwwwwwwgo ..olwgo..olwgo.. ......owwo...... ..owwgwwgo......',
  '....orrrrRRo.... ....owoooowo.... ..oyyyyYYyyyYo.. ..ooooo....o..o. ..orooyyo....... ..owwwwwwwwwwwgo ..olwgo..olwgo.. .......oo....... ...owwwgo.......',
  '.....orrRRo..... .....owoowo..... ..oyyyyyyyyyYo.. ................ .oRo..oyyo...... ...owwwwwwwwwgo. ..olwgo..olwgo.. ................ ....owgo........',
  '......oRRo...... ......owwo...... ...ooYYYYYYoo... ................ oRo....oyo...... ...owwwwwwwwwgo. ..ooooo..ooooo.. ................ .....oo.........',
  '.......oo....... .......oo....... .....oooooo..... ................ ooo.....oo...... ....oggggggggo.. ................ ................ ................',
  '................ ................ ................ ................ ................ ....oooooooooo.. ................ ................ ................',
]

/** window, tab, plate, button, button-down, cursor. */
export const PLAIN_ART: SkinArt = {
  pieces: [
    '.bbbbbbbbbbbbbbbbbbbbbb. .hhhhhhhhhhhhhhhhhhhhhh. ..mmmmmmmmmmmmmmmmmmmm.. ..kkkkkkkkkkkkkkkkkkkk.. ........................ .bbbbbbbbbbbbbbbbbbbbbb.',
    'bbbbbbbbbbbbbbbbbbbbbbbb bbbbbbbbbbbbbbbbbbbbbbbb .mppppppppppppppppppppm. .kbbbbbbbbbbbbbbbbbbbbk. ........................ bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbbppppppppppppppppppbbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbbllllllllllllllllllbbk ..kkkkkkkkkkkkkkkkkkkk.. bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk .kbbbbbbbbbbbbbbbbbbbbk. bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbbkkkkkkkkkkkkkkkkkkbbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbqqqqqqqqqqqqqqqqqqqqbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kbbqqqqqqqqqqqqqqqqqqbbk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbppppppppppppppppppppbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kmmmmmmmmmmmmmmmmmmmmmmk kbppppppppppppppppppppbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbbppppppppppppppppppbbb bbbbbbbbbbbbbbbbbbbbbbbb mppppppppppppppppppppppm kkmmmmmmmmmmmmmmmmmmmmkk kbbppppppppppppppppppbbk bbbbbbbbbbbbbbbbbbbbbbbb',
    'bbbbbbbbbbbbbbbbbbbbbbbb bbbbbbbbbbbbbbbbbbbbbbbb .mppppppppppppppppppppm. .kkkkkkkkkkkkkkkkkkkkkk. .kbbbbbbbbbbbbbbbbbbbbk. bbbbbbbbbbbbbbbbbbbbbbbb',
    '.bbbbbbbbbbbbbbbbbbbbbb. bbbbbbbbbbbbbbbbbbbbbbbb ..mmmmmmmmmmmmmmmmmmmm.. ..kkkkkkkkkkkkkkkkkkkk.. ..kkkkkkkkkkkkkkkkkkkk.. .bbbbbbbbbbbbbbbbbbbbbb.',
  ],
  icons: ICONS,
  pieceColours: { b: '#f2e8cf', h: '#fff8e6', p: '#15192b', q: '#2c3454', l: '#4a5580', m: '#b0a78f', k: '#0b0d18' },
  iconColours: {
    o: '#1d1420',
    l: '#ffffff',
    w: '#ece6d8',
    g: '#a59c94',
    r: '#e2384a',
    R: '#a81f3c',
    y: '#f7bf3a',
    Y: '#b97a1c',
  },
}

/** window, tab, plate, button, button-down, cursor. */
export const PAPER_ART: SkinArt = {
  pieces: [
    '..oooooooooooooooooooo.. ..oooooooooooooooooooo.. ..oooooooooooooooooooo.. ..oooooooooooooooooooo.. ........................ ..oooooooooooooooooooo..',
    '.oeeeeeeeeeeeeeeeeeeeeo. .oRRRRRRRRRRRRRRRRRRRRo. .oeeeeeeeeeeeeeeeeeeeeo. .owwwwwwwwwwwwwwwwwwwwo. ........................ .orrrrrrrrrrrrrrrrrrrro.',
    'oeppppppppppppppppppppeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo ..oooooooooooooooooooo.. orrrrrrrrrrrrrrrrrrrrrro',
    'oepipiiiiiiiiiiiiiipipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo .oiiiiiiiiiiiiiiiiiiiio. orrrrrrrrrrrrrrrrrrrrrro',
    'oepppippppppppppppipppeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oiiiiiiiiiiiiiiiiiiiiiio orrrrrrrrrrrrrrrrrrrrrro',
    'oepiiippppppppppppiiipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepippppppppppppppppipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepippppppppppppppppipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepippppppppppppppppipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepippppppppppppppppipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepippppppppppppppppipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepippppppppppppppppipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepippppppppppppppppipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepippppppppppppppppipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepippppppppppppppppipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepippppppppppppppppipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepippppppppppppppppipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepippppppppppppppppipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepiiippppppppppppiiipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo owppppppppppppppppppppwo oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepppippppppppppppipppeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo oippppppppppppppppppppio oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oepipiiiiiiiiiiiiiipipeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo oiiiiiiiiiiiiiiiiiiiiiio oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    'oeppppppppppppppppppppeo orrrrrrrrrrrrrrrrrrrrrro oeppppppppppppppppppppeo oiiiiiiiiiiiiiiiiiiiiiio oeeeeeeeeeeeeeeeeeeeeeeo orrrrrrrrrrrrrrrrrrrrrro',
    '.oeeeeeeeeeeeeeeeeeeeeo. orrrrrrrrrrrrrrrrrrrrrro .oeeeeeeeeeeeeeeeeeeeeo. .oiiiiiiiiiiiiiiiiiiiio. .oeeeeeeeeeeeeeeeeeeeeo. .orrrrrrrrrrrrrrrrrrrro.',
    '..oooooooooooooooooooo.. oooooooooooooooooooooooo ..oooooooooooooooooooo.. ..oooooooooooooooooooo.. ..oooooooooooooooooooo.. ..oooooooooooooooooooo..',
  ],
  icons: ICONS,
  pieceColours: { o: '#4a2f1b', e: '#e0c896', p: '#f5e8c8', w: '#fffaea', i: '#b08a58', r: '#8a3324', R: '#b4523c' },
  iconColours: {
    o: '#3a2214',
    l: '#e6eeee',
    w: '#93a7b0',
    g: '#5f747f',
    r: '#cf3f33',
    R: '#912a26',
    y: '#e9ae3c',
    Y: '#9c651c',
  },
}

/** window, tab, plate, button, button-down, cursor. */
export const WOOD_ART: SkinArt = {
  pieces: [
    '.oooooooooooooooooooooo. .oooooooooooooooooooooo. .oooooooooooooooooooooo. .oooooooooooooooooooooo. ........................ .oooooooooooooooooooooo.',
    'olllldlllllllllllldllllo oTTTTTTTTTTTTTTTTTTTTTTo ollllllllllllllllllllllo omllllllllllllllllllllmo ........................ otttttttttttttttttttttto',
    'olyYmdmmmmmmmmmmmmdmyYdo otttttttttttttttttttttto omppppppppppppppppppppmo ommmmmmmmmmmmmmmmmmmmmmo .oooooooooooooooooooooo. otttttttttttttttttttttto',
    'olYYmdmmmmmmmmmmmmdmYYdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo osssssssssssssssssssssso otttttttttttttttttttttto',
    'olmmoooooooooooooooommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo osssssssssssssssssssssso otttttttttttttttttttttto',
    'odddossssssssssssssodddo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olmmoppppppppppppppommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olmmoppppppppppppppommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olmmoppppppppppppppommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olmmoppppppppppppppommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olmmoppppppppppppppommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olmmoppppppppppppppommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olmmoppppppppppppppommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olmmoppppppppppppppommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olmmoppppppppppppppommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olmmoppppppppppppppommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olmmoppppppppppppppommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olmmoppppppppppppppommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'odddoppppppppppppppodddo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olmmoooooooooooooooommdo otttttttttttttttttttttto omppppppppppppppppppppmo omqqqqqqqqqqqqqqqqqqqqmo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olyYmdmmmmmmmmmmmmdmyYdo otttttttttttttttttttttto omppppppppppppppppppppmo oddddddddddddddddddddddo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'olYYmdmmmmmmmmmmmmdmYYdo otttttttttttttttttttttto omppppppppppppppppppppmo oddddddddddddddddddddddo oppppppppppppppppppppppo otttttttttttttttttttttto',
    'oddddddddddddddddddddddo otttttttttttttttttttttto ommmmmmmmmmmmmmmmmmmmmmo oddddddddddddddddddddddo oddddddddddddddddddddddo otttttttttttttttttttttto',
    '.oooooooooooooooooooooo. oooooooooooooooooooooooo .oooooooooooooooooooooo. .oooooooooooooooooooooo. .oooooooooooooooooooooo. .oooooooooooooooooooooo.',
  ],
  icons: ICONS,
  pieceColours: {
    o: '#24130a',
    m: '#9a6233',
    l: '#c98d4f',
    d: '#5a3418',
    p: '#4a2b17',
    s: '#38200f',
    q: '#7a4a26',
    t: '#e3b878',
    T: '#f6d9a4',
    y: '#ffe0a0',
    Y: '#7a4a1e',
  },
  iconColours: {
    o: '#24130a',
    l: '#ffffff',
    w: '#f3dfbb',
    g: '#b48e62',
    r: '#e04a35',
    R: '#a02a20',
    y: '#ffc94d',
    Y: '#b8741f',
  },
}

/** window, tab, plate, button, button-down, cursor. */
export const NIGHT_ART: SkinArt = {
  pieces: [
    '....oooooooooooooooo.... ....oooooooooooooooo.... ....oooooooooooooooo.... ....oooooooooooooooo.... ........................ ....oooooooooooooooo....',
    '..oovvvvvvvvvvvvvvvvso.. ..oossssssssssssssssoo.. ..ooddddddddddddddddoo.. ..oovvvvvvvvvvvvvvvvoo.. ........................ ..oottttttttttttttttoo..',
    '.oovvddddddddddddddvsoo. .oottttttttttttttttttoo. .ooddppppppppppppppddoo. .oovvqqqqqqqqqqqqqqvvoo. ....oooooooooooooooo.... .oottttttttttttttttttoo.',
    '.ovddpppppppppppppssSss. .otttttttttttttttttttto. .odppppppppppppppppppdo. .ovqqqqqqqqqqqqqqqqqqvo. ..oovvvvvvvvvvvvvvvvoo.. .otttttttttttttttttttto.',
    'ovvdppppppppppppppppsvvo otttttttttttttttttttttto oddppppppppppppppppppddo ovvqqqqqqqqqqqqqqqqqqvvo .oovvppppppppppppppvvoo. otttttttttttttttttttttto',
    'ovdpppppppppppppppppsdvo otttttttttttttttttttttto odppppppppppppppppppppdo ovqqqqqqqqqqqqqqqqqqqqvo .ovppppppppppppppppppvo. otttttttttttttttttttttto',
    'ovdppppppppppppppppppdvo otttttttttttttttttttttto odppppppppppppppppppppdo ovqqqqqqqqqqqqqqqqqqqqvo ovvppppppppppppppppppvvo otttttttttttttttttttttto',
    'ovdppppppppppppppppppdvo otttttttttttttttttttttto odppppppppppppppppppppdo ovqqqqqqqqqqqqqqqqqqqqvo ovppppppppppppppppppppvo otttttttttttttttttttttto',
    'ovdppppppppppppppppppdvo otttttttttttttttttttttto odppppppppppppppppppppdo ovqqqqqqqqqqqqqqqqqqqqvo ovppppppppppppppppppppvo otttttttttttttttttttttto',
    'ovdppppppppppppppppppdvo otttttttttttttttttttttto odppppppppppppppppppppdo ovqqqqqqqqqqqqqqqqqqqqvo ovppppppppppppppppppppvo otttttttttttttttttttttto',
    'ovdppppppppppppppppppdvo otttttttttttttttttttttto odppppppppppppppppppppdo ovqqqqqqqqqqqqqqqqqqqqvo ovppppppppppppppppppppvo otttttttttttttttttttttto',
    'ovdppppppppppppppppppdvo otttttttttttttttttttttto odppppppppppppppppppppdo ovqqqqqqqqqqqqqqqqqqqqvo ovppppppppppppppppppppvo otttttttttttttttttttttto',
    'ovdppppppppppppppppppdvo otttttttttttttttttttttto odppppppppppppppppppppdo ovqqqqqqqqqqqqqqqqqqqqvo ovppppppppppppppppppppvo otttttttttttttttttttttto',
    'ovdppppppppppppppppppdvo otttttttttttttttttttttto odppppppppppppppppppppdo ovqqqqqqqqqqqqqqqqqqqqvo ovppppppppppppppppppppvo otttttttttttttttttttttto',
    'ovdppppppppppppppppppdvo otttttttttttttttttttttto odppppppppppppppppppppdo ovqqqqqqqqqqqqqqqqqqqqvo ovppppppppppppppppppppvo otttttttttttttttttttttto',
    'ovdppppppppppppppppppdvo otttttttttttttttttttttto odppppppppppppppppppppdo ovqqqqqqqqqqqqqqqqqqqqvo ovppppppppppppppppppppvo otttttttttttttttttttttto',
    'ovdppppppppppppppppppdvo otttttttttttttttttttttto odppppppppppppppppppppdo ovqqqqqqqqqqqqqqqqqqqqvo ovppppppppppppppppppppvo otttttttttttttttttttttto',
    'ovdppppppppppppppppppdvo otttttttttttttttttttttto odppppppppppppppppppppdo ovvqqqqqqqqqqqqqqqqqqvvo ovppppppppppppppppppppvo otttttttttttttttttttttto',
    'ovdspppppppppppppppppdvo otttttttttttttttttttttto odppppppppppppppppppppdo odvqqqqqqqqqqqqqqqqqqvdo ovppppppppppppppppppppvo otttttttttttttttttttttto',
    'ovvsppppppppppppppppdvvo otttttttttttttttttttttto oddppppppppppppppppppddo oddvvqqqqqqqqqqqqqqvvddo ovvppppppppppppppppppvvo otttttttttttttttttttttto',
    '.ssSsspppppppppppppddvo. otttttttttttttttttttttto .odppppppppppppppppppdo. .oddvvvvvvvvvvvvvvvvddo. .ovppppppppppppppppppvo. .otttttttttttttttttttto.',
    '.oosvddddddddddddddvvoo. otttttttttttttttttttttto .ooddppppppppppppppddoo. .ooddddddddddddddddddoo. .oovvppppppppppppppvvoo. .oottttttttttttttttttoo.',
    '..osvvvvvvvvvvvvvvvvoo.. otttttttttttttttttttttto ..ooddddddddddddddddoo.. ..ooddddddddddddddddoo.. ..oovvvvvvvvvvvvvvvvoo.. ..oottttttttttttttttoo..',
    '....oooooooooooooooo.... oooooooooooooooooooooooo ....oooooooooooooooo.... ....oooooooooooooooo.... ....oooooooooooooooo.... ....oooooooooooooooo....',
  ],
  icons: ICONS,
  pieceColours: {
    o: '#07061c',
    v: '#8f8bff',
    d: '#443f9c',
    p: '#17143f',
    q: '#2f2a72',
    s: '#fff3c4',
    S: '#ffffff',
    t: '#cfccff',
  },
  iconColours: {
    o: '#07061c',
    l: '#ffffff',
    w: '#d9d8ff',
    g: '#8b87cf',
    r: '#ff5c8a',
    R: '#b8336f',
    y: '#ffd76a',
    Y: '#b98a3c',
  },
}
