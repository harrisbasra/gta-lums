// PAPER TRAIL, part three: the third student's arc. Available when signed in (the CAST entry with
// id 'player' takes the player's first name). Subtitles may address them as {player}; the voice
// lines never say the name (the `say` text drops it). Every character is fictional.

export const MISSIONS = [
  {
    id: 'y1', arc: 'player', letter: 'Y', title: 'The New Kid', char: 'player', requires: ['prologue'], signin: true,
    blurb: 'A fee balance of four lakh eighty thousand, and a stranger who knows the exact number.',
    start: 'poi:M2 Smoking Spot', hour: 17.6, reward: 10000,
    after: { call: 'y1.call', delay: 6 },
    steps: [
      { scene: 'y1.intro' },
      { checkpoint: 'run' },
      { spawn: [
        { ref: 'parcel', prop: 'parcel', at: ['poi:M2 Smoking Spot', 2, 1], blip: true },
        { ref: 'bike', car: 'cd70', at: ['poi:M2 Smoking Spot', -3, 4, 90], owner: 'player', blip: '#f0a030' },
      ] },
      { take: 'parcel', text: 'Pick up the <b>parcel</b>.' },
      { go: 'F2', r: 5, timer: 180, text: 'Deliver it to the <b>girls\' hostels</b>. The bike is yours.' },
      { scene: 'y1.drop' },
      { wanted: 1 },
      { escape: true, text: 'A guard saw the handover. <b>Lose him.</b>' },
    ],
  },
  {
    id: 'y2', arc: 'player', letter: 'Y', title: 'Exam Fever', char: 'player', requires: ['y1'], signin: true,
    blurb: 'Three hostels, three packets, one security round at nine.',
    start: 'M7', hour: 20.2, reward: 15000,
    after: { call: 'y2.call', delay: 6 },
    steps: [
      { scene: 'y2.intro' },
      { checkpoint: 'drops' },
      { spawn: [{ ref: 'bike', car: 'ybr125', at: ['M7', -3, 6, 90], owner: 'player', blip: '#f0a030' }] },
      { deliver: ['M1', 'M3', 'M7'], timer: 300, wantedAfter: 2, text: 'Drop a packet at <b>M1</b>, <b>M3</b> and <b>M7</b>. Any order.' },
      { escape: true, text: 'Security is on to you. <b>Lose them.</b>' },
      { scene: 'y2.end' },
    ],
  },
  {
    id: 'y3', arc: 'player', letter: 'Y', title: 'Clean Up', char: 'player', requires: ['y2', 'h3'], signin: true,
    blurb: 'Kamran Dogar wants to meet you. Nobody wants Kamran Dogar to want to meet them.',
    start: 'poi:M6 Smoking Spot', hour: 21.1, reward: 25000,
    after: { call: 'y3.call', delay: 6 },
    steps: [
      { scene: 'y3.intro' },
      { checkpoint: 'hunt' },
      { give: { weapon: 'pistol', ammo: 30 } },
      { spawn: [{ ref: 'shani', look: 'shani', at: ['poi:Law Back Smoking Spot', 0, 2], brain: 'idle', anim: 'phone', blip: true, name: 'Shani', hp: 60 }] },
      { go: ['poi:Law Back Smoking Spot', 0, 14], r: 10, text: 'Find <b>Shani</b> behind the Law School.' },
      { fn: 'panic', ref: 'shani' },
      { kill: ['shani'], text: 'Shani has seen you. <b>Take him down.</b>', lose: { ref: 'shani', m: 170 } },
      { wanted: 2 },
      { escape: true, text: 'Lose the <b>police</b>.' },
      { scene: 'y3.outro' },
    ],
  },
];

export const SCENES = {
  // ---------------------------------------------------------------- Y1 The New Kid
  'y1.intro': {
    at: 'poi:M2 Smoking Spot', hour: 17.6,
    cast: { player: { who: 'player', at: [0, 0], face: 0, anim: 'phone' } },
    lines: [
      { caption: 'Unknown number', shot: 'wide', wait: 1.6 },
      ['jugnu', '{player}. New on campus. Financial aid. And a fee balance of four lakh, eighty thousand rupees. The accounts office sends its regards.', { say: 'New on campus. Financial aid. And a fee balance of four laakh, eighty thousand rupees. The accounts office sends its regards.', phone: true, shot: 'close:player' }],
      ['player', 'Who is this?'],
      ['jugnu', 'A friend. Your scholarship covers tuition. It does not cover your mother\'s hospital bills back home. I can.', { phone: true, shot: 'push:player' }],
      ['player', 'I\'m not selling anything. I\'m not that guy.'],
      ['jugnu', 'Nobody is that guy, until the fee challan arrives. One parcel. M2 to the girls\' hostels. Three minutes. Ten thousand rupees.', { say: 'Nobody is that guy, until the fee chaalaan arrives. One parcel. M two to the girls\' hostels. Three minutes. Ten thousand rupees.', phone: true, shot: 'wide' }],
      ['player', 'What\'s in the parcel?', { shot: 'close:player' }],
      ['jugnu', 'Paper. Just paper. The most valuable paper in Lahore this week.', { phone: true }],
    ],
  },
  'y1.drop': {
    at: 'here', hour: 17.8,
    cast: {
      player: { who: 'player', at: [0, 0], face: 0 },
      shani: { look: 'shani', at: [0.2, 1.5], face: 180 },
    },
    lines: [
      ['shani', 'You\'re the new runner? Jugnu is scraping the bottom of the barrel now. Relax. I\'m joking. Mostly.', { say: 'You\'re the new runner? Joognoo is scraping the bottom of the barrel now. Relax. I\'m joking. Mostly.', shot: 'two:player,shani' }],
      ['shani', 'Finance final, tomorrow. Answers in, grades up, everybody\'s happy. Welcome to the economy, yaar.', { shot: 'close:shani', act: { shani: { anim: 'interact' } } }],
      ['player', 'That\'s it? People just... buy the exam?', { shot: 'close:player' }],
      ['shani', 'People buy everything, jani. Grades, seats, sifarish. You\'re only the delivery boy. Don\'t think too hard. Thinking is bad for business.', { say: 'People buy everything, jaani. Grades, seats, sifaarish. You\'re only the delivery boy. Don\'t think too hard. Thinking is bad for business.', shot: 'close:shani' }],
      ['guard', 'Oye! You two! What\'s in the packet?', { say: 'Oyay! You two! What\'s in the packet?', shot: 'wide', act: { shani: { run: [[12, 20]] } } }],
    ],
  },
  'y1.call': {
    phone: true, caller: 'jugnu', number: 'Unknown number',
    lines: [
      ['jugnu', 'Ten thousand, as promised. Check your wallet.'],
      ['player', 'A guard saw my face.'],
      ['jugnu', 'Guards see many faces. They only remember the ones who don\'t tip. Rest. Tomorrow is busier.'],
    ],
  },

  // ---------------------------------------------------------------- Y2 Exam Fever
  'y2.intro': {
    at: 'M7', hour: 20.2,
    cast: {
      player: { who: 'player', at: [0, 3], face: 0 },
      billa: { look: 'billa', at: [0.3, 4.6], face: 180, anim: 'foldArms' },
    },
    lines: [
      ['billa', 'So you\'re Jugnu\'s new kid. Skinny. Good. Skinny ones run fast.', { say: 'So you\'re Joognoo\'s new kid. Skinny. Good. Skinny ones run fast.', shot: 'close:billa' }],
      ['player', 'Jugnu said one more job and my fee is covered.', { say: 'Joognoo said one more job and my fee is covered.', shot: 'ots:billa>player' }],
      ['billa', 'Jugnu says many things. Billa says this. Three hostels. Three packets. M1, M3, M7. Taara tablets. Exam season special.', { say: 'Joognoo says many things. Billa says this. Three hostels. Three packets. M one, M three, M seven. Taaraa tablets. Exam season special.', shot: 'push:billa' }],
      ['player', 'Pills? I signed up for paper. Not pills.', { shot: 'close:player' }],
      ['billa', 'You signed up when you took the money, jani. Security does its round at nine. Don\'t be there at nine.', { say: 'You signed up when you took the money, jaani. Security does its round at nine. Don\'t be there at nine.', shot: 'two:player,billa' }],
    ],
  },
  'y2.end': {
    at: 'here', hour: 21.0,
    cast: { player: { who: 'player', at: [0, 0], face: 0, anim: 'phone' } },
    lines: [
      ['player', 'Three for three. And my mother thinks I\'m in the library.', { shot: 'close:player' }],
    ],
  },
  'y2.call': {
    phone: true, caller: 'jugnu', number: 'Unknown number',
    lines: [
      ['jugnu', 'Billa is impressed. That is rare. And not a good thing.'],
      ['player', 'How much longer?'],
      ['jugnu', 'Until the debt is paid. Debts on this campus are like attendance. Nobody is ever quite sure what the number is.'],
    ],
  },

  // ---------------------------------------------------------------- Y3 Clean Up
  'y3.intro': {
    at: 'poi:M6 Smoking Spot', hour: 21.1,
    cast: {
      player: { who: 'player', at: [0, 0], face: 0 },
      dogar: { look: 'dogar', at: [0, 2.4], face: 180, ref: 'dogarScene' },
      billa: { look: 'billa', at: [1.6, 2.8], face: -150, anim: 'foldArms', ref: 'billaScene' },
    },
    lines: [
      ['dogar', 'So this is the new one. Sit. No, not in the car. The ground is fine.', { shot: 'low:dogar' }],
      ['dogar', 'My name is Kamran Dogar. I build buildings. Libraries, hostels, mosques. My name is on half the bricks in this city.', { say: 'My name is Kamraan Dogger. I build buildings. Libraries, hostels, mosques. My name is on half the bricks in this city.', shot: 'close:dogar' }],
      ['dogar', 'And like every builder, I have a problem with leaks.', { shot: 'push:dogar' }],
      ['dogar', 'Shani. Green shirt. He talked to the roommate. Now he is selling my papers on his own little app. Cheaper. In my own house.', { say: 'Shaani. Green shirt. He talked to the roommate. Now he is selling my papers on his own little app. Cheaper. In my own house.', shot: 'ots:player>dogar' }],
      ['player', 'What do you want me to do?', { shot: 'close:player' }],
      ['dogar', 'Beta, I am a construction man. When a wall is rotten, you don\'t paint it. You take it down.', { say: 'Baytaa, I am a construction man. When a wall is rotten, you don\'t paint it. You take it down.', shot: 'close:dogar' }],
      ['billa', 'Fifteen rounds. You only need one.', { shot: 'two:player,billa', act: { billa: { anim: 'interact' } } }],
      ['player', 'And my debt?', { shot: 'close:player' }],
      ['dogar', 'Gone. Like Shani.', { say: 'Gone. Like Shaani.', shot: 'low:dogar' }],
    ],
  },
  'y3.outro': {
    at: 'here', hour: 21.6,
    cast: { player: { who: 'player', at: [0, 0], face: 0, anim: 'phone' } },
    lines: [
      ['player', 'His phone. One message, unsent. Dani is in the Power House basement. Tell the roommate.', { say: 'His phone. One message, unsent. Danny is in the Power House basement. Tell the roommate.', shot: 'close:player' }],
      ['player', 'He was trying to help.', { shot: 'push:player' }],
      ['player', 'What did I just do.', { shot: 'aerial' }],
    ],
  },
  'y3.call': {
    phone: true, caller: 'jugnu', number: 'Unknown number',
    lines: [
      ['jugnu', 'Dogar is pleased. I am not. You are in the ledger now. Permanently.', { say: 'Dogger is pleased. I am not. You are in the ledger now. Permanently.' }],
      ['player', 'There\'s a guy in the Power House. Dani. Shani was going to...', { say: 'There\'s a guy in the Power House. Danny. Shaani was going to...' }],
      ['jugnu', 'I know where Dani is. I have always known. Knowing is cheap. Doing is expensive.', { say: 'I know where Danny is. I have always known. Knowing is cheap. Doing is expensive.' }],
    ],
  },
};
