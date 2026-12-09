// Shadow Snake tuning, its five forms and the journal pages. Pure data: change numbers here, not in the logic.

export const SHADOW_CFG = {
  first: [25, 40],        // seconds of play before it can first rise (random in range)
  gap: [20, 45],          // seconds until the next appearance
  trickedGap: [35, 50],   // longer rest after you destroy it
  life: 20,               // seconds a hunt lasts
  warn: 4,                // seconds of omens before it rises
  falseAlarm: .2,         // chance the omens come and nothing rises
  len: 7,                 // body length in cells (nemesis halves are shorter)
  histMax: 600,           // how many of your past steps it remembers this run
  pactFrom: 4, pactChance: .12, pactCost: 30, pactSecs: 15, betray: .1,
  mirrorFrom: 10, mirrorChance: .08, mirrorAfterJournal: .25, mirrorSecs: 15,
  memKey: 'shadowMind',   // save key (memory for guests, the database for signed-in players)
};

// It changes form as you meet it more often (counted across all your runs).
export const FORMS = [
  { id: 'echo',    name: 'Echo',    at: 0,  power: 'Copies your path a few steps behind',
    col: { a: 0x2c1844, b: 0x120a1e, belly: 0x3c2654, head: 0x22123a }, opacity: .82 },
  { id: 'hunter',  name: 'Hunter',  at: 3,  power: 'Predicts your turns and cuts you off',
    col: { a: 0x3a1230, b: 0x14060f, belly: 0x4a1a3a, head: 0x2a0a20 }, opacity: .86 },
  { id: 'mimic',   name: 'Mimic',   at: 6,  power: 'Copies and steals your power-ups',
    col: { a: 0x123a44, b: 0x06141a, belly: 0x1c4a54, head: 0x0c2a33 }, opacity: .86 },
  { id: 'wraith',  name: 'Wraith',  at: 10, power: 'Passes through a wall and races you to food',
    col: { a: 0x9a9ab8, b: 0x3a3a58, belly: 0xc8c8e0, head: 0x6a6a8a }, opacity: .55 },
  { id: 'nemesis', name: 'Nemesis', at: 15, power: 'Splits in two: one hunts, one blocks',
    col: { a: 0x1a0606, b: 0x050101, belly: 0x2a0a0a, head: 0x120303 }, opacity: .92 },
].map((f, rank) => ({ ...f, rank }));
export const formAt = meetings => FORMS.reduce((f, F) => (meetings >= F.at ? F : f), FORMS[0]);
export const nextForm = meetings => FORMS.find(F => F.at > meetings) || null;

// Shadow Journal: one page per shard. Shards drop when you trick it or win a mirror hunt.
export const PAGES = [
  'It came the first time you hesitated.',
  'It does not hunger for food. It hungers for your habits.',
  'Every turn you make, it writes down.',
  'The coins it takes are never spent. It keeps them for you. Waiting.',
  'It rises where you last fell.',
  'It learned your fear of walls before you did.',
  'Some say it can be bargained with. Some say it always lies.',
  'It was not born. It was left behind.',
  'Each time you die, a little of you stays on the board.',
  'The Wraith walks where walls should stop it.',
  'It is not chasing you. It is trying to become you.',
  'When it splits, both halves remember you.',
  'The board forgets nothing. Neither does it.',
  'I was you, many runs ago.',
  'Turn the mirror. Hunt what hunts you.',
];
export const REVEAL = 'The Shadow is every run you lost. Each death left a trace of how you move, and the traces learned to move together. '
  + 'It was never trying to end you, only to become you. Now the mirror turns both ways: sometimes it will flee, and you will hunt it.';
