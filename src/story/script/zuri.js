// PAPER TRAIL, part two: Zuri's arc (SDSB, second year, treasurer of the Ventures Society, a
// fictional student society). Same format as harris.js. Every character is fictional.

export const MISSIONS = [
  {
    id: 'z1', arc: 'zuri', letter: 'Z', title: 'Sponsorship', char: 'zuri', requires: ['prologue'],
    blurb: 'Saad has found the society a sponsor. Twenty lakh. In cash. In a gym bag.',
    start: { int: 'pdc', spot: 'table1', or: 'PDC' }, hour: 13.6, reward: 3000,
    after: { call: 'z1.call', delay: 6 },
    steps: [
      { scene: 'z1.intro' },
      { checkpoint: 'tail' },
      { spawn: [
        { ref: 'zcar', car: 'civic', color: '#8c1f3c', at: ['PDC', -5, 12, 90], owner: 'zuri', blip: '#e0607e' },
        { ref: 'saadcar', car: 'corolla', color: '#151515', at: ['PDC', 6, 16, 90], driver: 'saad', route: ['Power House', 0, 24], speed: 7, wait: 4, blip: true },
      ] },
      { enter: 'zcar', text: 'Get in <b style="color:#e0607e">your car</b>. Saad is leaving.' },
      { follow: 'saadcar', near: 10, far: 85, lose: 12, text: 'Follow <b>Saad</b>. Don\'t let him spot you.' },
      { go: ['Power House', -16, 30], r: 5, text: 'Find somewhere to <b>watch</b> from.' },
      { scene: 'z1.outro' },
    ],
  },
  {
    id: 'z2', arc: 'zuri', letter: 'Z', title: 'Cover Drive', char: 'zuri', requires: ['z1'],
    blurb: 'A charity cricket match for flood relief, organised by Saad. Inverted commas very much intended.',
    start: 'poi:Cricket Ground', hour: 16.0, reward: 4500,
    after: { call: 'z2.call', delay: 5 },
    steps: [
      { scene: 'z2.intro' },
      { minigame: 'cricket', opts: { mode: 'match', overs: 1, target: 18, wickets: 3 }, text: 'Bat for the society eleven. Keep Saad watching the pitch.', fallback: { wait: 2 } },
      { scene: 'z2.after' },
      { checkpoint: 'steal' },
      { spawn: [{ ref: 'phone', prop: 'phone', at: ['poi:Cricket Ground', -40, -30], blip: true }] },
      { take: 'phone', text: 'Steal <b>Saad\'s phone</b> from his kit bag by the pavilion.' },
      { spawn: [
        { ref: 'g1', look: 'goon', at: ['poi:Cricket Ground', 20, 25], brain: 'attack', weapon: 'pistol', blip: true },
        { ref: 'g2', look: 'goon2', at: ['poi:Cricket Ground', 30, 15], brain: 'attack', blip: true },
        { ref: 'billa', look: 'billa', at: ['poi:Cricket Ground', 25, 30], brain: 'attack', weapon: 'pistol', hp: 160, blip: true, name: 'Billa' },
      ] },
      { give: { weapon: 'pistol', ammo: 45 } },
      { kill: 'hostile', orFlee: 140, text: 'Billa saw you. <b>Get away</b> with the phone.' },
    ],
  },
  {
    id: 'z3', arc: 'zuri', letter: 'Z', title: 'Insurance', char: 'zuri', requires: ['z2'],
    blurb: 'Saad filmed you taking the bag. The video lives on a laptop that lives in his car.',
    start: 'SDSB', hour: 22.2, reward: 5000,
    after: { call: 'z3.call', delay: 6 },
    steps: [
      { scene: 'z3.intro' },
      { checkpoint: 'steal' },
      { give: { weapon: 'molotov', ammo: 3 } },
      { spawn: [
        { ref: 'scar', car: 'civic', color: '#121212', at: ['M2', 6, 14, 90], blip: true, name: 'Saad\'s Civic' },
        { ref: 'g1', look: 'goon2', at: ['M2', 2, 12, 0], brain: 'guard', weapon: 'bat' },
      ] },
      { enter: 'scar', text: 'Steal <b>Saad\'s black Civic</b> from outside M2.' },
      { wreck: 'scar', away: { from: 'M2', m: 90 }, text: 'Drive it <b>somewhere quiet</b> (90 m from the hostels) and destroy it. Molotovs are on <kbd>Tab</kbd>.' },
      { scene: 'z3.outro' },
    ],
  },
  {
    id: 'z4', arc: 'zuri', letter: 'Z', title: 'Gala Night', char: 'zuri', requires: ['z3'],
    blurb: 'The winter gala, live-streamed. Zuri\'s speech is a slideshow of every rupee Dogar washed.',
    start: 'Sports Complex', hour: 20.5, reward: 8000,
    after: { call: 'z4.call', delay: 5 },
    steps: [
      { scene: 'z4.intro' },
      { checkpoint: 'hold' },
      { give: { weapon: 'smg', ammo: 160 } },
      { spawn: [{ ref: 'mehr', look: 'mehr', at: ['Sports Complex', -2, 4, 0], brain: 'idle', anim: 'phone', protect: true, name: 'Mehr' }] },
      { survive: 150, bar: 'Upload', stop: 0.94, at: 'Sports Complex', r: 45, text: 'Hold the <b>Sports Complex</b> until the upload finishes. Keep <b>Mehr</b> alive.', waves: [
        { t: 8, spawn: [
          { look: 'goon', at: ['Sports Complex', 30, 40], brain: 'attack', weapon: 'pistol' },
          { look: 'goon2', at: ['Sports Complex', -25, 42], brain: 'attack', weapon: 'bat' },
        ] },
        { t: 40, spawn: [
          { look: 'goon', at: ['Sports Complex', 40, 30], brain: 'attack', weapon: 'pistol' },
          { look: 'goon2', at: ['Sports Complex', 35, 45], brain: 'attack', weapon: 'pistol' },
          { look: 'goon', at: ['Sports Complex', -35, 35], brain: 'attack' },
        ] },
        { t: 80, spawn: [
          { look: 'goon2', at: ['Sports Complex', -40, 30], brain: 'attack', weapon: 'smg' },
          { look: 'goon', at: ['Sports Complex', 20, 50], brain: 'attack', weapon: 'pistol' },
          { look: 'goon', at: ['Sports Complex', -10, 55], brain: 'attack', weapon: 'pistol' },
        ] },
        { t: 115, spawn: [
          { look: 'goon2', at: ['Sports Complex', 45, 20], brain: 'attack', weapon: 'smg' },
          { look: 'goon', at: ['Sports Complex', -45, 25], brain: 'attack', weapon: 'pistol' },
        ] },
      ] },
      { scene: 'z4.outro' },
    ],
  },
];

export const SCENES = {
  // ---------------------------------------------------------------- Z1 Sponsorship
  'z1.intro': {
    at: { int: 'pdc', spot: 'table1', or: 'PDC' }, hour: 13.6,
    cast: {
      zuri: { who: 'zuri', at: [-0.7, 2.4], face: 60 },
      saad: { look: 'saad', at: [0.8, 2.8], face: -110 },
      mehr: { look: 'mehr', at: [-1.2, 3.8], face: 120, anim: 'phone' },
    },
    lines: [
      ['saad', 'Zuri! Treasurer of the year. Sit, sit. Have a fry. They\'re cold, but they\'re free.', { shot: 'wide' }],
      ['zuri', 'Saad, you said urgent. My urgent is an eight a.m. final in Corporate Finance. So make it quick.', { shot: 'close:zuri' }],
      ['saad', 'Simple. The Ventures Society gets a sponsor for the winter gala. Dogar Builders. Twenty lakh. Cash.', { say: 'Simple. The Ventures Society gets a sponsor for the winter gala. Dogger Builders. Twenty laakh. Cash.', shot: 'close:saad', act: { saad: { anim: 'interact' } } }],
      ['zuri', 'Cash? Who sponsors a student society in cash? That\'s not a sponsorship, Saad. That\'s a ransom.'],
      ['saad', 'Dogar sahab is old school. Doesn\'t trust banks. You deposit it in small amounts, put it in the books as ticket sales. Easy.', { say: 'Dogger saahab is old school. Doesn\'t trust banks. You deposit it in small amounts, put it in the books as ticket sales. Easy.' }],
      ['mehr', 'Zuri. That is literally the definition of money laundering. I took one law elective and even I know that.', { shot: 'close:mehr' }],
      ['saad', 'Mehr, jaan, nobody asked the film club. Zuri. Think. The gala is dead without this money. And your name is on the gala.', { say: 'Mehr, jaan, nobody asked the film club. Zuri. Think. The gala is dead without this money. And your name is on the gala.', shot: 'ots:zuri>saad' }],
      ['zuri', 'Fine. But I want to meet this sponsor of yours.', { shot: 'close:zuri' }],
      ['saad', 'Dogar sahab doesn\'t do meetings. Deposit the money. Bas.', { say: 'Dogger saahab doesn\'t do meetings. Deposit the money. Bus.', act: { saad: { walk: [[6, 10], [8, 15]] } } }],
      ['zuri', 'He\'s in a hurry. Mehr, hold my bag. I\'m following him.', { shot: 'two:zuri,mehr' }],
      ['mehr', 'Of course you are. Text me when you\'re dead.'],
    ],
  },
  'z1.outro': {
    at: ['Power House', 0, 22], hour: 13.9,
    cast: {
      saad: { look: 'saad', at: [0, 0], face: 90, ref: 'saadScene' },
      billa: { look: 'billa', at: [1.4, 0.4], face: -90, anim: 'foldArms', ref: 'billaScene' },
      goon: { look: 'goon', at: [-2, -2.5], face: 180, anim: 'carry', ref: 'goonScene' },
    },
    lines: [
      ['billa', 'Saad bhai, you\'re late. Dogar sahab doesn\'t like late.', { say: 'Saad bhaai, you\'re late. Dogger saahab doesn\'t like late.', shot: 'far:billa', handheld: 1 }],
      ['saad', 'Relax, Billa. The money\'s moving. The society girl took the bag.', { shot: 'two:saad,billa', handheld: 1 }],
      ['billa', 'And the other one? The roommate? He was at the library today.', { handheld: 1 }],
      ['saad', 'Not my problem. My problem is these boxes. How many this time?', { handheld: 1 }],
      ['billa', 'Ten thousand tablets. Taara. Exam season, bhai. Every topper in Lahore wants to stay awake for three days.', { say: 'Ten thousand tablets. Taaraa. Exam season, bhaai. Every topper in Lahore wants to stay awake for three days.', shot: 'close:billa', handheld: 1 }],
      ['zuri', 'Pills. And papers. Saad, you absolute snake.', { shot: 'far:saad', handheld: 2 }],
    ],
  },
  'z1.call': {
    phone: true, caller: 'mehr', number: 'Mehr',
    lines: [
      ['mehr', 'Status? Are you alive? Blink twice.'],
      ['zuri', 'Saad is moving pills through the Power House with a man called Billa. And our gala money is their laundry.'],
      ['mehr', 'So we go to the administration?'],
      ['zuri', 'With what? A shaky video and a bag of cash with my fingerprints all over it? No. First, we get leverage.'],
    ],
  },

  // ---------------------------------------------------------------- Z2 Cover Drive
  'z2.intro': {
    at: 'poi:Cricket Ground', hour: 16.0,
    cast: {
      zuri: { who: 'zuri', at: [0, 0], face: 0 },
      mehr: { look: 'mehr', at: [1.2, 0.6], face: -100 },
      saad: { look: 'saad', at: [-1, 4], face: 170, hold: 'bat' },
    },
    lines: [
      ['mehr', 'A charity cricket match. Organised by Saad. For flood relief.', { shot: 'aerial' }],
      ['zuri', 'Every rupee goes through the society account and comes out clean. Clever. Disgusting. But clever.', { shot: 'two:zuri,mehr' }],
      ['saad', 'Zuri! You\'re padding up for the society eleven. Don\'t look at me like that, it\'s good PR.', { shot: 'close:saad', act: { saad: { walk: [[-0.5, 2]] } } }],
      ['zuri', 'I\'ll play. Where\'s your phone, Saad? You\'re never without it.', { shot: 'ots:saad>zuri' }],
      ['saad', 'In my kit bag in the pavilion. Today I\'m a sportsman. Phones are for losers.', { shot: 'close:saad' }],
      ['mehr', 'His phone has everything. Dogar\'s numbers, the deposits, all of it.', { say: 'His phone has everything. Dogger\'s numbers, the deposits, all of it.', shot: 'close:mehr' }],
      ['zuri', 'Then I play the match. And you keep his eyes on the pitch.', { shot: 'close:zuri' }],
    ],
  },
  'z2.after': {
    at: 'poi:Cricket Ground', hour: 16.6,
    cast: {
      zuri: { who: 'zuri', at: [0, 0], face: 0, hold: 'bat' },
      saad: { look: 'saad', at: [0.4, 1.6], face: 170 },
    },
    lines: [
      ['saad', 'Not bad, treasurer. You bat the way you budget. Aggressively.', { shot: 'two:zuri,saad' }],
      ['zuri', 'Thanks. Go and get your trophy photo.', { shot: 'close:zuri', act: { saad: { walk: [[8, 14]] } } }],
    ],
  },
  'z2.call': {
    phone: true, caller: 'saad', number: 'Saad',
    lines: [
      ['saad', 'Zuri. Where is my phone?'],
      ['zuri', 'Which phone? The one with Dogar sahab\'s messages? Or the one with the deposit slips?', { say: 'Which phone? The one with Dogger saahab\'s messages? Or the one with the deposit slips?' }],
      ['saad', 'You have no idea what you\'re doing. These people bury people, Zuri. Literally. Under the new foundations.'],
      ['zuri', 'Then you should have thought about that before you put my name on their money.'],
      ['saad', 'Give it back by tomorrow, or the whole campus sees a video of you taking a bag of cash. From PDC. I have it.', { say: 'Give it back by tomorrow, or the whole campus sees a video of you taking a bag of cash. From P D C. I have it.' }],
      ['zuri', 'You filmed me.'],
      ['saad', 'Insurance, jaan. Everyone has some.'],
    ],
  },

  // ---------------------------------------------------------------- Z3 Insurance
  'z3.intro': {
    at: 'SDSB', hour: 22.2,
    cast: {
      zuri: { who: 'zuri', at: [0, 2.6], face: 20 },
      mehr: { look: 'mehr', at: [1.3, 3.2], face: -110, anim: 'phone' },
    },
    lines: [
      ['mehr', 'The video is on Saad\'s laptop, and his laptop never leaves his car. Black Civic. He loves that car. He named it.', { shot: 'two:zuri,mehr' }],
      ['zuri', 'What did he name it?', { shot: 'close:zuri' }],
      ['mehr', 'Zuri.', { shot: 'close:mehr' }],
      ['zuri', 'I am going to destroy that car with my own hands.', { shot: 'push:zuri' }],
      ['mehr', 'Burn it, sink it, I don\'t care. Just make sure the laptop goes with it. No cloud backup. I checked. He\'s too cheap to pay for storage.', { shot: 'wide' }],
    ],
  },
  'z3.outro': {
    at: 'here', hour: 22.6,
    cast: { zuri: { who: 'zuri', at: [0, 0], face: 0 } },
    lines: [
      ['zuri', 'Bye bye, Zuri. You were the better one of us.', { shot: 'close:zuri' }],
    ],
  },
  'z3.call': {
    phone: true, caller: 'mehr', number: 'Mehr',
    lines: [
      ['mehr', 'Zuri. Check the society group. Saad... somebody beat him up. Badly. He\'s at the hospital telling everyone it was a car accident.'],
      ['zuri', 'Dogar\'s people.', { say: 'Dogger\'s people.' }],
      ['mehr', 'Because he lost the phone. Because of us.'],
      ['zuri', 'Because he made a deal with a man who solves problems with his fists. We didn\'t make him do that.'],
      ['zuri', 'Tell me that\'s true, Mehr.'],
    ],
  },

  // ---------------------------------------------------------------- Z4 Gala Night
  'z4.intro': {
    at: 'Sports Complex', hour: 20.5,
    cast: {
      zuri: { who: 'zuri', at: [0, 3], face: 30 },
      mehr: { look: 'mehr', at: [1.2, 3.6], face: -110, anim: 'phone' },
    },
    lines: [
      ['mehr', 'The gala goes live in five. Three hundred people inside, two thousand on the stream. Your speech is loaded.', { shot: 'aerial' }],
      ['zuri', 'My speech is a slideshow of Dogar\'s deposits, Saad\'s phone, and every rupee that went through my society.', { say: 'My speech is a slideshow of Dogger\'s deposits, Saad\'s phone, and every rupee that went through my society.', shot: 'close:zuri' }],
      ['mehr', 'You\'re going to blow up your own society on a live stream.', { shot: 'close:mehr' }],
      ['zuri', 'It was never my society. It was Dogar\'s laundromat, with a logo.', { say: 'It was never my society. It was Dogger\'s laundromat, with a logo.', shot: 'push:zuri' }],
      ['mehr', 'The upload takes three minutes. The WiFi here is... the WiFi here.', { shot: 'two:zuri,mehr' }],
      ['zuri', 'Then we hold the building for three minutes.', { shot: 'close:zuri' }],
    ],
  },
  'z4.outro': {
    at: 'Sports Complex', hour: 20.8,
    cast: {
      zuri: { who: 'zuri', at: [0, 6], face: 180 },
      mehr: { look: 'mehr', at: [0.5, 3], face: 0, anim: 'cower' },
      billa: { look: 'billa', at: [-0.4, 2.6], face: 0, hold: 'pistol', ref: 'billaScene' },
    },
    lines: [
      ['billa', 'Bas! Enough!', { say: 'Bus! Enough!', shot: 'close:billa', handheld: 1 }],
      ['mehr', 'Zuri!', { shot: 'close:mehr', handheld: 1 }],
      ['billa', 'Dogar sahab says: the upload stops, or the film girl stops. Power House. Tonight. Bring the phone.', { say: 'Dogger saahab says: the upload stops, or the film girl stops. Power House. Tonight. Bring the phone.', shot: 'ots:zuri>billa', handheld: 1 }],
      ['zuri', 'Let her go, Billa!', { shot: 'close:zuri', handheld: 1 }],
      ['billa', 'Come and get her, madam treasurer.', { act: { billa: { walk: [[-6, -6]] }, mehr: { walk: [[-5, -6.5]] } }, handheld: 1 }],
      ['zuri', 'Ninety four percent. It stopped at ninety four.', { shot: 'push:zuri' }],
    ],
  },
  'z4.call': {
    phone: true, caller: 'harris', number: 'Harris', outgoing: true,
    lines: [
      ['zuri', 'Harris? You don\'t know me. Zuri, SDSB. I think we have the same problem. His name is Dogar.', { say: 'Harris? You don\'t know me. Zuri, S D S B. I think we have the same problem. His name is Dogger.' }],
      ['harris', 'Let me guess. Does Jugnu call you too?', { say: 'Let me guess. Does Joognoo call you too?' }],
      ['zuri', 'Every day. Like a bad ex.'],
      ['harris', 'Meet me at the Khoka. Bring everything you have.'],
    ],
  },
};
