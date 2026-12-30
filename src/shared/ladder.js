// Career mode: four weight classes, five fighters each, the last one holding the belt. All names
// are invented. `level` drives reactions, blocking and combos (bot.js); nobody gets hidden damage
// or health. Looks live in the client (fight/cast.js).
const F = (id, name, nick, style, level, age, height, weight, reach, record) => ({ id, name, nick, style, level, age, height, weight, reach, record })

export const CLASSES = [
  { id: 'feather', name: 'Featherweight', belt: '#5fd38a', fighters: [
    F('pip', 'Pip Marlowe', 'The Intern', 'defender', 0.05, 19, 168, 64, 170, '0-3'),
    F('dov', 'Dov Kettle', 'Tea Time', 'kicker', 0.12, 23, 171, 65, 173, '2-4'),
    F('rosa', 'Rosa Quill', 'Paper Cut', 'counter', 0.18, 26, 166, 65, 171, '5-3'),
    F('benji', 'Benji Oduya', 'Hot Sauce', 'pressure', 0.24, 24, 173, 66, 178, '7-2'),
    F('mika', 'Mika Tanaka', 'The Metronome', 'counter', 0.32, 28, 170, 66, 176, '12-1'),
  ] },
  { id: 'welter', name: 'Welterweight', belt: '#5aa9ff', fighters: [
    F('gus', 'Gus Pallo', 'Lunch Break', 'pressure', 0.3, 35, 178, 77, 180, '9-9'),
    F('ines', 'Ines Varga', 'Whiplash', 'kicker', 0.37, 27, 174, 76, 181, '8-3'),
    F('tobi', 'Tobi Lark', 'Early Bird', 'defender', 0.42, 22, 181, 77, 186, '10-2'),
    F('sable', 'Sable Knox', 'Lights Out', 'counter', 0.47, 30, 177, 77, 184, '14-4'),
    F('ivo', 'Ivo Brandt', 'The Foreman', 'pressure', 0.54, 33, 182, 77, 188, '19-2'),
  ] },
  { id: 'middle', name: 'Middleweight', belt: '#c98bff', fighters: [
    F('rufus', 'Rufus Hale', 'Barn Door', 'defender', 0.5, 34, 185, 84, 189, '13-7'),
    F('nadia', 'Nadia Storm', 'Forecast', 'kicker', 0.56, 26, 180, 83, 188, '11-1'),
    F('cade', 'Cade Moreno', 'Double Shift', 'pressure', 0.61, 29, 183, 84, 187, '16-5'),
    F('osei', 'Osei Grant', 'The Professor', 'counter', 0.67, 36, 186, 84, 195, '22-3'),
    F('lena', 'Lena Frost', 'Cold Front', 'kicker', 0.74, 31, 182, 84, 193, '24-1'),
  ] },
  { id: 'heavy', name: 'Heavyweight', belt: '#ffcf4a', fighters: [
    F('bruno', 'Bruno Tack', 'Moving Van', 'pressure', 0.7, 32, 193, 112, 200, '17-6'),
    F('jaxon', 'Jaxon Reef', 'Undertow', 'defender', 0.76, 28, 196, 108, 205, '15-2'),
    F('viktor', 'Viktor Salt', 'Old Iron', 'counter', 0.82, 41, 191, 110, 198, '31-8'),
    F('amara', 'Amara Voss', 'Sledge', 'kicker', 0.89, 29, 188, 105, 201, '20-0'),
    F('magnus', 'Magnus Thorne', 'The Last Word', 'pressure', 1, 34, 199, 118, 211, '33-0'),
  ] },
]
export const LADDER = CLASSES.flatMap((c, ci) => c.fighters.map((f, i) => ({ ...f, classIndex: ci, classId: c.id, champion: i === c.fighters.length - 1 })))
export const fighterById = (id) => LADDER.find((f) => f.id === id) ?? null
// step: how many ladder fighters this player has beaten in order (0..LADDER.length).
export const ladderAt = (step) => LADDER[Math.min(LADDER.length - 1, Math.max(0, step))]
