import type { Drawing } from './drawing.ts'

// From our own example game, `games/harvest`, and its starter sheet.

/** A head as wide as its picture: nothing is free beside it. */
export const WIDE_FLOWER: Drawing = {
  rows: [
    '......aaaa......',
    '.....abbbba.....',
    '....abbbccba....',
    '....abbcccca....',
    '..aabbddddccaa..',
    '.abbbdeeeedcbba.',
    'abbbdeeeffgdccha',
    'abbcdeefffgdccha',
    'ahccdgfffggdchha',
    'ahhhdggggggdhhha',
    '.ahhcdggggdhhha.',
    '..aahcddddhhaa..',
    '....ahccchha....',
    '....ahhhhhha....',
    '.....ahhhha.....',
    '......aaaa......',
    '.......ij.......',
    '.......ij.......',
    '.......ij.......',
    '...kkkkij.......',
    '..klllikj.......',
    '..kiiiikj.......',
    '..kiiiikj.......',
    '...kkkkij.kkkk..',
    '.......ijklllik.',
    '.......ijkiiiik.',
    '.......ijkiiiik.',
    '.......ij.kkkk..',
    '.......ij.......',
    '.......ij.......',
    '.......ij.......',
    '.......ij.......',
  ],
  colours: {
    a: '#6b3a1c',
    b: '#ffe98a',
    c: '#f8c832',
    d: '#4a2a26',
    e: '#dfa463',
    f: '#b87444',
    g: '#8a4f32',
    h: '#d99a1f',
    i: '#2f7d3f',
    j: '#4da843',
    k: '#1d4a35',
    l: '#8fd05a',
  },
}

/** Three with a brown head, and blades between them. */
export const REEDS: Drawing = {
  rows: [
    '................',
    '.aaa............',
    '.aba............',
    '.aba........aaa.',
    '.aba.aaa....aba.',
    '.aba.aba....aba.',
    '.aaa.aba.cdcaba.',
    '.ddd.aba.cdcaba.',
    'edddcaba.cdcaaa.',
    'edddcaaa.cdc.dc.',
    'edddcede.cdc.dc.',
    'edddcede.cefcdc.',
    '.eddeedefcedcdc.',
    '.eddefdecdedcdc.',
    '.edecedecececdc.',
    '.ececececececec.',
  ],
  colours: {
    a: '#4a2a26',
    b: '#b87444',
    c: '#1d4a35',
    d: '#2f7d3f',
    e: '#4da843',
    f: '#8fd05a',
  },
}

/** Four blades of one foot. */
export const TUFT: Drawing = {
  rows: [
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '...........a..a.',
    '........a..b..b.',
    '........b..b.b..',
    '.........b.bbc..',
    '.........cbcbc..',
    '................',
    '................',
  ],
  colours: {
    a: '#8fd05a',
    b: '#4da843',
    c: '#2f7d3f',
  },
}

/** No stem is to be seen. */
export const FLOWER_IN_LEAVES: Drawing = {
  rows: [
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '.......aaa......',
    '.......aba......',
    '.....aacbcaa....',
    '.....abbdbba....',
    '....eeeabaeee...',
    '....effabaffe...',
    '.....efffffe....',
    '......eefee.....',
  ],
  colours: {
    a: '#914b1e',
    b: '#c66527',
    c: '#a35422',
    d: '#ffc90e',
    e: '#639535',
    f: '#7bad2c',
  },
}

/** Thick all over. */
export const CACTUS: Drawing = {
  rows: [
    '......aaaa......',
    '.....abbbba.....',
    '...aaabbbba.....',
    '..abbacccca.....',
    '..accacccdaaa...',
    '..adcaccccabba..',
    '..accbccccacca..',
    '..acccccccadca..',
    '...accccccbcca..',
    '....aaccccccca..',
    '.....adccccca...',
    '.....accccaa....',
    '.....acccca.....',
    '.....acccda.....',
    '.....acccca.....',
    '.....acccca.....',
  ],
  colours: {
    a: '#648c32',
    b: '#88bd32',
    c: '#7bad2c',
    d: '#73a228',
  },
}

/** It gets wider down to the ground. */
export const FIR: Drawing = {
  rows: [
    '................',
    '.......a........',
    '......aba.......',
    '.....abbba......',
    '.....abbba......',
    '....abcccba.....',
    '....abcccba.....',
    '...abdddddba....',
    '...abcccccba....',
    '..abcccccccba...',
    '..adcccccccda...',
    '.accdddddddcca..',
    '.accccccccccca..',
    'accccccccccccca.',
    '.aaacccccccaaa..',
    '....aaaaaaa.....',
  ],
  colours: {
    a: '#648c32',
    b: '#88bd32',
    c: '#7bad2c',
    d: '#73a228',
  },
}
