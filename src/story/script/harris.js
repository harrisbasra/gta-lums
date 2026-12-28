// PAPER TRAIL, part one: the prologue and Harris's arc (SSE, final year, M5).
// Lines are [speaker, subtitle, options]. options.say is what the voice actor reads when it differs
// from the subtitle (Urdu respelled for the TTS, or a name the audio must not say).
// Places: see src/story/places.js. [place, right, forward, faceDeg] offsets are metres in the frame of
// the place (forward points out of the building's door side); faceDeg 0 = facing out, 180 = facing in.
// Every character is fictional (see cast.js).

export const MISSIONS = [
  {
    id: 'prologue', arc: 'harris', letter: 'H', title: 'Orientation', char: 'harris',
    blurb: 'Your roommate has been gone for three nights. His charger is still here.',
    start: 'M5', hour: 2.75, reward: 500, auto: true,
    steps: [
      { scene: 'pro.open' },
      { go: 'Khoka', text: 'Go to the <b>Khoka</b>. Ask Chacha Noor for Dani\'s usual.', hint: 'Hold <kbd>Shift</kbd> to sprint.' },
      { scene: 'pro.khoka' },
      { call: 'pro.call' },
    ],
  },
  {
    id: 'h1', arc: 'harris', letter: 'H', title: 'Dead Drop', char: 'harris', requires: ['prologue'],
    blurb: 'Dani hid something in the computer science stacks. Somebody else wants it too.',
    start: 'Library', hour: 9.2, reward: 2500,
    after: { call: 'h1.call', delay: 8 },
    steps: [
      { scene: 'h1.intro' },
      { checkpoint: 'fight' },
      { give: { weapon: 'bat', ammo: 1 } },
      { spawn: [
        { ref: 'billa', look: 'billa', at: ['Library', 1, 9, 180], brain: 'attack', weapon: 'bat', hp: 160, blip: true, name: 'Billa' },
        { ref: 'g1', look: 'goon', at: ['Library', -3, 11, 180], brain: 'attack', blip: true },
        { ref: 'g2', look: 'goon2', at: ['Library', 4, 12, 180], brain: 'attack', weapon: 'bat', blip: true },
      ] },
      { kill: 'hostile', orFlee: 90, text: 'Deal with <b>Billa\'s men</b>, or lose them. Your bat is on <kbd>Tab</kbd>.' },
      { go: 'M5', text: 'Get back to <b>M5</b> with the drive.' },
      { scene: 'h1.outro' },
    ],
  },
  {
    id: 'h2', arc: 'harris', letter: 'H', title: 'Root Access', char: 'harris', requires: ['h1'],
    blurb: 'The drive is encrypted. The GPU rig is in the SSE lab. The lab closed an hour ago.',
    start: 'SSE', hour: 23.1, reward: 4000,
    after: { call: 'h2.call', delay: 6 },
    steps: [
      { scene: 'h2.intro' },
      { checkpoint: 'hack' },
      { wanted: 1 },
      { hack: [['SSE', -14, 3], ['SSE', 12, 4], ['SSE', 0, 9]], time: 6, text: 'Crack the drive on the <b>three lab terminals</b>. Stay at each one until it finishes.' },
      { escape: true, text: 'Lose <b>campus security</b>.' },
      { scene: 'h2.outro' },
    ],
  },
  {
    id: 'h3', arc: 'harris', letter: 'H', title: 'Khoka Confidential', char: 'harris', requires: ['h2'],
    blurb: 'Jugnu is sending a courier with something for you. Chacha Noor does not like the look of him.',
    start: 'Khoka', hour: 19.2, reward: 3500,
    after: { call: 'h3.call', delay: 6 },
    steps: [
      { scene: 'h3.intro' },
      { checkpoint: 'chase' },
      { chase: 'shani', catch: 2.4, lose: 160, text: 'Catch <b>Shani</b>. Sprint with <kbd>Shift</kbd>.' },
      { scene: 'h3.caught' },
    ],
  },
  {
    id: 'h4', arc: 'harris', letter: 'H', title: 'The Committee', char: 'harris', requires: ['h3'],
    blurb: 'The Convener meets Dogar every Thursday. Today is Thursday.',
    start: 'Academic Block', hour: 17.4, reward: 6000,
    after: { call: 'h4.call', delay: 6 },
    steps: [
      { scene: 'h4.intro' },
      { checkpoint: 'tail' },
      { spawn: [
        { ref: 'hcar', car: 'cd70', at: ['Academic Block', -6, 9, 90], owner: 'harris', blip: '#5aa6e6' },
        { ref: 'akcar', car: 'corolla', color: '#9aa3ab', at: ['Academic Block', 4, 16, 90], driver: 'akhtar', route: ['Power House', 0, 18], speed: 6.5, wait: 10, blip: true },
      ] },
      { enter: 'hcar', text: 'Akhtar is getting in his car. Take <b style="color:#5aa6e6">the bike</b>.' },
      { follow: 'akcar', near: 10, far: 80, lose: 12, text: 'Follow <b>Akhtar</b>. Keep your distance.' },
      { hold: ['Power House', 0, 18], near: 9, far: 38, time: 18, text: 'Record the meeting. Stay <b>close enough to hear</b> but out of their way.', spawn: [
        { ref: 'dogar', look: 'dogar', at: ['Power House', 1.2, 17, 180], brain: 'idle', anim: 'foldArms' },
        { ref: 'akhtar', look: 'akhtar', at: ['Power House', -0.6, 18.6, 0], brain: 'idle', anim: 'talk' },
        { ref: 'billa', look: 'billa', at: ['Power House', 3.5, 15, 160], brain: 'idle', weapon: 'pistol', hp: 160 },
      ] },
      { scene: 'h4.meet' },
      { give: { weapon: 'pistol', ammo: 60 } },
      { despawn: ['dogar', 'akhtar', 'akcar'] },
      { spawn: [
        { ref: 'billa', look: 'billa', at: ['Power House', 3, 16, 0], brain: 'attack', weapon: 'pistol', hp: 160, blip: true, name: 'Billa' },
        { ref: 'g1', look: 'goon', at: ['Power House', -4, 14, 0], brain: 'attack', weapon: 'pistol', blip: true },
        { ref: 'g2', look: 'goon2', at: ['Power House', 7, 12, 0], brain: 'attack', weapon: 'pistol', blip: true },
        { ref: 'g3', look: 'goon', at: ['Power House', -8, 10, 0], brain: 'attack', weapon: 'smg', blip: true },
      ] },
      { kill: 'hostile', orFlee: 150, text: 'Get away from <b>Dogar\'s men</b>. Your pistol is on <kbd>Tab</kbd>.' },
    ],
  },
];

export const SCENES = {
  // ---------------------------------------------------------------- prologue
  'pro.open': {
    at: { int: 'hostel-room', spot: 'bed', or: 'M5' }, hour: 2.75, opening: true,
    cast: { harris: { who: 'harris', at: [0, 2.2], face: 180, anim: 'phone' } },
    lines: [
      { caption: 'LUMS, Lahore. Finals week.', shot: 'aerial', wait: 3.6 },
      { caption: '2:47 AM. Male Hostel 5.', shot: 'wide', wait: 2.6 },
      ['harris', 'Dani? Dani, yaar, it\'s almost three. You said one hour at the Khoka. Max.', { say: 'Danny? Danny, yaar, it\'s almost three. You said one hour at the Khoka. Max.' }],
      ['harris', 'Third night in a row. Your laptop is gone. Your charger is still here. You never go anywhere without your charger.', { act: { harris: { anim: 'interact' } } }],
      ['harris', 'What is... a second phone? Taped behind the AC vent? Bhai, who are you, Jason Bourne?', { act: { harris: { anim: 'phone' } } }],
      ['dani', 'Harris. If you\'re hearing this, I\'m in trouble. Real trouble. Not quiz trouble.', { shot: 'close:harris', phone: true }],
      ['dani', 'The app I built last summer. Parcha. It was never a startup. It\'s how they sell the papers. Exam papers, yaar. Every final on campus.', { shot: 'push:harris', phone: true }],
      ['dani', 'I tried to walk away. They don\'t let you walk away. Don\'t go to security. And don\'t trust the committee.', { phone: true }],
      ['dani', 'Go to the Khoka. Ask Chacha Noor for my usual. He\'ll know what it means.', { phone: true }],
      ['harris', 'Your usual is a doodh patti with four sugars, you psychopath.', { say: 'Your usual is a dood putti with four sugars, you psychopath.' }],
      ['harris', 'Okay. Okay. Khoka.'],
    ],
  },
  'pro.khoka': {
    at: 'Khoka', hour: 3.0,
    cast: {
      harris: { who: 'harris', at: [0.6, 3.2], face: 180 },
      chacha: { look: 'chacha', at: [0, 1.6], face: 0, anim: 'foldArms' },
    },
    lines: [
      ['chacha', 'Harris beta! At this hour? These exams have turned all of you into owls.', { say: 'Harris baytaa! At this hour? These exams have turned all of you into owls.', shot: 'wide' }],
      ['harris', 'Chacha, Dani\'s usual. He said you\'d know.', { say: 'Chaachaa, Danny\'s usual. He said you\'d know.' }],
      ['chacha', 'Doodh patti, four sugars. And this.', { say: 'Dood putti, four sugars. And this.', act: { chacha: { anim: 'interact' } } }],
      ['chacha', 'He left it on Tuesday. He said, if I\'m not back by Friday, give it to the roommate who snores.'],
      ['harris', 'I don\'t snore.'],
      ['chacha', 'Beta, the whole of M5 knows you snore. Listen. Some men came asking for him. Not students. Big gaari, black windows, one number plate on the front, a different one on the back.', { say: 'Baytaa, the whole of M five knows you snore. Listen. Some men came asking for him. Not students. Big gaari, black windows, one number plate on the front, a different one on the back.' }],
      ['chacha', 'Whatever Dani got into, it is not a chai matter. Go carefully.', { say: 'Whatever Danny got into, it is not a chai matter. Go carefully.' }],
      ['harris', 'A library card. Dani hasn\'t been to the library since orientation. There\'s a call number on the back. Q A seventy six point nine.', { say: 'A library card. Danny hasn\'t been to the library since orientation. There\'s a call number on the back. Q A seventy six point nine.', shot: 'close:harris' }],
      ['harris', 'Computer science stacks. Dani, you sneaky little...', { say: 'Computer science stacks. Danny, you sneaky little...' }],
    ],
  },
  'pro.call': {
    phone: true, caller: 'jugnu', number: 'Unknown number',
    lines: [
      ['jugnu', 'Harris. Final year, SSE, a room in M5. You snore, I hear.', { say: 'Harris. Final year, S S E, a room in M five. You snore, I hear.' }],
      ['harris', 'Who is this? How did you get this number?'],
      ['jugnu', 'People call me Jugnu. The little light you see when everything else is dark. Poetic, na?', { say: 'People call me Joognoo. The little light you see when everything else is dark. Poetic, naa?' }],
      ['jugnu', 'Your roommate owes some very serious people. I can help you find him. Not for free. Nothing on this campus is free, except the WiFi, and even that doesn\'t work.'],
      ['jugnu', 'Get some sleep. The library opens at eight. So do the people looking for what Dani left.', { say: 'Get some sleep. The library opens at eight. So do the people looking for what Danny left.' }],
    ],
  },

  // ---------------------------------------------------------------- H1 Dead Drop
  'h1.intro': {
    at: { int: 'library', spot: 'stacks', or: 'Library' }, hour: 9.2,
    cast: {
      harris: { who: 'harris', at: [0, 2], face: 180 },
      billa: { look: 'billa', at: [3.5, 6], face: -150, ref: 'billaScene' },
    },
    lines: [
      ['harris', 'Q A seventy six. Four shelves of books nobody has opened since two thousand and eight.', { shot: 'wide' }],
      ['harris', 'Come on, Dani... There.', { say: 'Come on, Danny... There.', act: { harris: { anim: 'interact' } } }],
      ['harris', 'A USB drive inside Introduction to Algorithms. Of course. Nobody would ever open that book voluntarily.', { shot: 'close:harris' }],
      ['billa', 'Oye! You. Yes, you, glasses. What\'s in the book?', { say: 'Oyay! You. Yes, you, glasses. What\'s in the book?', shot: 'ots:harris>billa', act: { billa: { walk: [[1.5, 4]] } } }],
      ['harris', 'Uh... knowledge? Have you heard of it?'],
      ['billa', 'Funny. Billa likes funny. Give me the drive, and maybe Billa only breaks one hand. You need the other one for your exams.', { shot: 'close:billa' }],
      ['harris', 'Yeah, see, that\'s a very generous offer, but... no.', { act: { harris: { anim: 'nod' } } }],
    ],
  },
  'h1.outro': {
    at: 'M5', hour: 9.6,
    cast: { harris: { who: 'harris', at: [0, 2.5], face: 0 } },
    lines: [
      ['harris', 'Okay. Breathe. They were waiting for me in the stacks. Which means somebody told them I\'d be there.', { shot: 'close:harris' }],
      ['harris', 'And the drive is encrypted. Of course it is. I need the SSE lab, a GPU, and probably a lawyer.', { say: 'And the drive is encrypted. Of course it is. I need the S S E lab, a G P U, and probably a lawyer.', shot: 'wide' }],
    ],
  },
  'h1.call': {
    phone: true, caller: 'jugnu', number: 'Unknown number',
    lines: [
      ['jugnu', 'That was loud, Harris. Billa has a temper, and a cousin in every hostel.'],
      ['harris', 'You sent me in there knowing they\'d be waiting.'],
      ['jugnu', 'I sent you in there knowing you would survive. There is a difference. Decrypt the drive. Then we will talk about my fee.'],
    ],
  },

  // ---------------------------------------------------------------- H2 Root Access
  'h2.intro': {
    at: { int: 'sse-atrium', spot: 'entrance', or: 'SSE' }, hour: 23.1,
    cast: {
      harris: { who: 'harris', at: [0, 3], face: 180 },
      guard: { look: 'guard', at: [-6, 7], face: 140, ref: 'guardScene' },
    },
    lines: [
      ['harris', 'SSE at midnight. The only building on campus that never actually sleeps. Just like its students.', { say: 'S S E at midnight. The only building on campus that never actually sleeps. Just like its students.', shot: 'aerial' }],
      ['harris', 'The lab terminals can split the key between them. Security does a round every ten minutes. And the door code is still one two three four. Because of course it is.', { shot: 'close:harris' }],
      ['guard', 'Oye! Who\'s there? The labs closed at eleven!', { say: 'Oyay! Who\'s there? The labs closed at eleven!', shot: 'ots:harris>guard', act: { guard: { walk: [[-3.5, 5]] } } }],
      ['harris', 'Just a final year student, uncle. Crying over his thesis. Totally normal.'],
      ['guard', 'Card dikhao. Show me your card.', { say: 'Card dikhaao. Show me your card.', shot: 'close:guard' }],
      ['harris', 'Ah. Yeah. About that.', { act: { harris: { run: [[8, 4]] } } }],
    ],
  },
  'h2.outro': {
    at: 'here', hour: 23.6,
    cast: { harris: { who: 'harris', at: [0, 0], face: 0, anim: 'phone' } },
    lines: [
      ['harris', 'Okay, Dani. What did you leave me? A ledger. Spreadsheets. Dani, you beautiful nerd.', { say: 'Okay, Danny. What did you leave me? A ledger. Spreadsheets. Danny, you beautiful nerd.', shot: 'close:harris' }],
      ['harris', 'Every paper sold this semester. Course codes, prices, buyers. Forty thousand for a midterm. A lakh for a final.', { say: 'Every paper sold this semester. Course codes, prices, buyers. Forty thousand for a midterm. A laakh for a final.' }],
      ['harris', 'And the supplier. Codename: the Convener. Paid in cash, by Dogar Builders. Who the hell is the Convener?', { say: 'And the supplier. Codename: the Convener. Paid in cash, by Dogger Builders. Who the hell is the Convener?', shot: 'push:harris' }],
      ['dani', 'Harris, if you got this far, you\'re smarter than I gave you credit for. The papers come from inside. Someone who sees every exam before it\'s printed.', { phone: true, shot: 'wide' }],
      ['dani', 'Dogar\'s crew is doing the renovation work. That\'s how the papers get out. Through the walls. Literally.', { say: 'Dogger\'s crew is doing the renovation work. That\'s how the papers get out. Through the walls. Literally.', phone: true }],
      ['harris', 'Dani. Where are you?', { say: 'Danny. Where are you?', shot: 'close:harris' }],
    ],
  },
  'h2.call': {
    phone: true, caller: 'jugnu', number: 'Unknown number',
    lines: [
      ['jugnu', 'The ledger is interesting, isn\'t it?'],
      ['harris', 'You\'re watching me now?'],
      ['jugnu', 'I watch everyone. That is the job. Your Convener is a man called Akhtar. Committee man. Clean shirts, dirty hands.'],
      ['harris', 'And what do you want for this?'],
      ['jugnu', 'A favour. Later. With me it is always later.'],
    ],
  },

  // ---------------------------------------------------------------- H3 Khoka Confidential
  'h3.intro': {
    at: 'Khoka', hour: 19.2,
    cast: {
      harris: { who: 'harris', at: [0.8, 3.4], face: 180 },
      chacha: { look: 'chacha', at: [0, 1.6], face: 0 },
      shani: { look: 'shani', at: [-5, 6.5], face: -120, keep: true, brain: 'flee', blip: true, name: 'Shani' },
    },
    lines: [
      ['chacha', 'Harris beta. That boy in the green shirt. He has been asking which room you live in.', { say: 'Harris baytaa. That boy in the green shirt. He has been asking which room you live in.', shot: 'two:harris,chacha' }],
      ['harris', 'Green shirt. Backpack. Looks like he has never been to a single class in his life. Jugnu\'s courier.', { say: 'Green shirt. Backpack. Looks like he has never been to a single class in his life. Joognoo\'s courier.', shot: 'ots:harris>shani' }],
      ['harris', 'Shani, right? Jugnu says you have something for me.', { say: 'Shaani, right? Joognoo says you have something for me.', act: { harris: { walk: [[-1.5, 4.6]] }, shani: { face: 'harris' } } }],
      ['shani', 'Jugnu says a lot of things. Dogar sahab pays more. Sorry, roommate.', { say: 'Joognoo says a lot of things. Dogger saahab pays more. Sorry, roommate.', shot: 'close:shani' }],
      ['harris', 'Oh, come on.', { shot: 'close:harris', act: { shani: { run: [[-16, 14]] } } }],
    ],
  },
  'h3.caught': {
    at: 'here', hour: 19.4,
    cast: {
      harris: { who: 'harris', at: [0, 0], face: 0 },
      shani: { look: 'shani', at: [0, 1.4], face: 180, anim: 'cower' },
    },
    lines: [
      ['shani', 'Okay, okay! Haath chhoro! I\'m just a runner, bhai!', { say: 'Okay, okay! Haath chhoro! I\'m just a runner, bhaai!', shot: 'close:shani' }],
      ['harris', 'Where is Dani?', { say: 'Where is Danny?', shot: 'ots:shani>harris' }],
      ['shani', 'Dani? The coder? Dogar\'s people picked him up last week. He was going to give the app\'s server to a newspaper.', { say: 'Danny? The coder? Dogger\'s people picked him up last week. He was going to give the app\'s server to a newspaper.', shot: 'close:shani' }],
      ['shani', 'He\'s alive. Probably. Dogar needs him. The app keeps breaking and nobody else understands the code.', { say: 'He\'s alive. Probably. Dogger needs him. The app keeps breaking and nobody else understands the code.' }],
      ['harris', 'Where?'],
      ['shani', 'I don\'t know! Somewhere on campus. Dogar likes to keep his things close. Ask the committee man, Akhtar. He meets Dogar every Thursday after his meeting.', { say: 'I don\'t know! Somewhere on campus. Dogger likes to keep his things close. Ask the committee man, Akhtar. He meets Dogger every Thursday after his meeting.' }],
      ['harris', 'Today is Thursday.', { shot: 'close:harris' }],
      ['shani', 'Then you\'d better run, roommate.', { act: { shani: { run: [[10, -20]] } } }],
    ],
  },
  'h3.call': {
    phone: true, caller: 'jugnu', number: 'Unknown number',
    lines: [
      ['jugnu', 'You let Shani go. Sentimental.', { say: 'You let Shaani go. Sentimental.' }],
      ['harris', 'He\'s a kid.'],
      ['jugnu', 'So are you. That is what worries me.'],
    ],
  },

  // ---------------------------------------------------------------- H4 The Committee
  'h4.intro': {
    at: { int: 'academic', spot: 'corridor', or: 'Academic Block' }, hour: 17.4,
    cast: {
      akhtar: { look: 'akhtar', at: [0, 3], face: 0, anim: 'phone' },
      harris: { who: 'harris', at: [-5, 7.5], face: 150 },
    },
    lines: [
      ['akhtar', 'Yes, Dogar sahab. The finals are printed tonight. Same arrangement. No. Not on the phone.', { say: 'Yes, Dogger saahab. The finals are printed tonight. Same arrangement. No. Not on the phone.', shot: 'close:akhtar' }],
      ['akhtar', 'And Dogar sahab, the boy. The coder. Our arrangement did not include... that.', { say: 'And Dogger saahab, the boy. The coder. Our arrangement did not include... that.', shot: 'push:akhtar' }],
      ['harris', 'Mr. Akhtar. Convener of the Standing Committee on Examination Conduct. Our guardian of integrity.', { shot: 'ots:harris>akhtar' }],
      ['akhtar', 'I will be at the usual place in ten minutes.', { shot: 'wide', act: { akhtar: { walk: [[4, 12]] } } }],
    ],
  },
  'h4.meet': {
    at: ['Power House', 0, 18], hour: 17.8,
    cast: {
      dogar: { look: 'dogar', at: [1.2, -1], face: 180, anim: 'foldArms', ref: 'dogarScene' },
      akhtar: { look: 'akhtar', at: [-0.6, 0.6], face: 0, ref: 'akhtarScene' },
      billa: { look: 'billa', at: [3.5, -3], face: 160, hold: 'pistol', ref: 'billaScene' },
    },
    lines: [
      ['dogar', 'Akhtar sahab. Always on time. Integrity.', { say: 'Akhtar saahab. Always on time. Integrity.', shot: 'two:dogar,akhtar', handheld: 1 }],
      ['akhtar', 'Spare me, Dogar. The envelope. And I want the boy released. This has gone too far.', { say: 'Spare me, Dogger. The envelope. And I want the boy released. This has gone too far.', handheld: 1 }],
      ['dogar', 'The boy is fixing my app. When he is done, he goes home. Maybe.', { shot: 'close:dogar', handheld: 1 }],
      ['akhtar', 'Maybe is not an answer.', { handheld: 1 }],
      ['dogar', 'Maybe is the only answer I give committee men.', { shot: 'push:dogar', handheld: 1 }],
      ['billa', 'Dogar sahab. Someone is in the trees. Glasses.', { say: 'Dogger saahab. Someone is in the trees. Glasses.', shot: 'close:billa', handheld: 1 }],
      ['dogar', 'Ah. The roommate. Billa, he has seen too much. Make sure he sees nothing else.', { shot: 'close:dogar', handheld: 1, act: { billa: { anim: 'aim' } } }],
    ],
  },
  'h4.call': {
    phone: true, caller: 'jugnu', number: 'Unknown number',
    lines: [
      ['jugnu', 'You have the recording?'],
      ['harris', 'Akhtar, Dogar, an envelope of cash, and Dani\'s location. They\'re keeping him close. The Power House.', { say: 'Akhtar, Dogger, an envelope of cash, and Danny\'s location. They\'re keeping him close. The Power House.' }],
      ['jugnu', 'Then the game is nearly over. Choose your moves carefully, Harris. Endgames are where people get greedy.'],
    ],
  },
};
