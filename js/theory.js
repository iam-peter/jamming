'use strict';
/* =====================================================================
   Jam Buddy – music theory, kept as simple as possible.
   Notes are "pitch classes" 0..11 (C = 0, C# = 1 … B = 11).
   ===================================================================== */
const T = (() => {
  const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const OPEN = [40, 45, 50, 55, 59, 64]; // standard tuning, low E … high e (MIDI numbers)
  const STRING_NAMES = ['E', 'A', 'D', 'G', 'B', 'e'];
  const mod = (n, m = 12) => ((n % m) + m) % m;

  // Which keys are normally written with flats instead of sharps
  const useFlats = (root, minor) =>
    (minor ? [2, 7, 0, 5, 10, 3] : [5, 10, 3, 8, 1]).includes(mod(root));
  const pretty = s => s.replace(/#/g, '♯').replace(/([A-G])b/g, '$1♭');
  const noteName = (pc, flats) => (flats ? FLAT : SHARP)[mod(pc)];
  const niceNote = (pc, flats) => pretty(noteName(pc, flats));

  const INTERVAL = ['1', '♭2', '2', '♭3', '3', '4', '♭5', '5', '♭6', '6', '♭7', '7'];

  // One colour per chord position in the key, so you can recognise chords by colour
  const DEGREE_COLOR = [
    '#f5a524', // I   home
    '#e0c21a', // ♭II
    '#22b8cf', // ii
    '#9ccc3d', // ♭III
    '#f06aa8', // iii
    '#16b981', // IV
    '#94a3b8', // ♭V / ♯iv
    '#ef4f4f', // V
    '#d36bf0', // ♭VI
    '#8b7cf6', // vi
    '#4b8bf5', // ♭VII
    '#fb7185', // vii
  ];

  const ROLE = {
    0: 'home chord', 1: 'dark neighbour', 2: 'the “two” chord', 3: 'bright surprise',
    4: 'the “three” chord', 5: 'the “four” – moving away', 6: 'passing chord',
    7: 'the “five” – pulls you home', 8: 'big & epic', 9: 'sad twin of home',
    10: 'rock-anthem chord', 11: 'very tense',
  };

  const CHORD_TYPES = {
    '':     { name: 'Major',           iv: [0, 4, 7],          mood: 'Happy, bright, stable' },
    'm':    { name: 'Minor',           iv: [0, 3, 7],          mood: 'Sad, soft, emotional' },
    '7':    { name: 'Dominant 7th',    iv: [0, 4, 7, 10],      mood: 'Bluesy, restless – wants to move' },
    'maj7': { name: 'Major 7th',       iv: [0, 4, 7, 11],      mood: 'Dreamy, jazzy, soft' },
    'm7':   { name: 'Minor 7th',       iv: [0, 3, 7, 10],      mood: 'Mellow, smooth, soulful' },
    '5':    { name: 'Power chord',     iv: [0, 7],             mood: 'Neutral & heavy – rock / metal' },
    'sus2': { name: 'Suspended 2nd',   iv: [0, 2, 7],          mood: 'Open, airy, floating' },
    'sus4': { name: 'Suspended 4th',   iv: [0, 5, 7],          mood: 'Hanging – wants to resolve' },
    '6':    { name: 'Major 6th',       iv: [0, 4, 7, 9],       mood: 'Sweet, retro, swingy' },
    'm6':   { name: 'Minor 6th',       iv: [0, 3, 7, 9],       mood: 'Mysterious, film-noir' },
    'add9': { name: 'Add 9',           iv: [0, 4, 7, 2],       mood: 'Shimmery, modern pop' },
    '9':    { name: 'Dominant 9th',    iv: [0, 4, 7, 10, 2],   mood: 'Funky, soulful' },
    'm9':   { name: 'Minor 9th',       iv: [0, 3, 7, 10, 2],   mood: 'Lush, neo-soul' },
    '13':   { name: 'Dominant 13th',   iv: [0, 4, 7, 10, 2, 9], mood: 'Big-band, jazzy' },
    '7sus4':{ name: '7 sus4',          iv: [0, 5, 7, 10],      mood: 'Open, modern, funky' },
    'dim':  { name: 'Diminished',      iv: [0, 3, 6],          mood: 'Tense, spooky' },
    'm7b5': { name: 'Half-diminished', iv: [0, 3, 6, 10],      mood: 'Dark jazz tension' },
    'dim7': { name: 'Diminished 7th',  iv: [0, 3, 6, 9],       mood: 'Horror-movie tension' },
    'aug':  { name: 'Augmented',       iv: [0, 4, 8],          mood: 'Dreamy, unresolved' },
  };
  const TYPE_SYMBOL = { m7b5: 'm7♭5' };
  // Explicit order (JS would otherwise put number-like keys such as '7' first)
  const TYPE_ORDER = ['', 'm', '7', 'maj7', 'm7', '5', 'sus2', 'sus4', '6', 'm6', 'add9', '9', 'm9', '13',
    '7sus4', 'dim', 'm7b5', 'dim7', 'aug'];

  // "Easy chords": replace fancy chords with the basic major/minor version
  const SIMPLE = { '7': '', maj7: '', m7: 'm', '9': '', m9: 'm', '13': '', '6': '', m6: 'm',
    add9: '', '7sus4': 'sus4', m7b5: 'dim', dim7: 'dim', sus2: '', aug: '' };
  const simplify = type => (type in SIMPLE ? SIMPLE[type] : type);

  /* A chord's notes are written from its root: the third of A is C♯ (two letters up
     from A), never D♭ – whatever the key prefers. Spellings a beginner would trip
     over (E♯, C♭, double sharps) fall back to the plain name. */
  const LETTERS = 'CDEFGAB', LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
  const IV_STEP = [0, 1, 1, 2, 2, 3, 4, 4, 4, 5, 6, 6]; // how many letters above the root each step is written
  /** { pitch class: name } for every note of the chord. `flats` decides only how the root is written. */
  function chordSpelling(root, type, flats) {
    const out = {}, rootL = LETTERS.indexOf(noteName(root, flats)[0]);
    for (const iv of CHORD_TYPES[type].iv) {
      const pc = mod(root + iv), l = (rootL + IV_STEP[mod(iv)]) % 7;
      const acc = mod(pc - LETTER_PC[l] + 6) - 6;
      const name = LETTERS[l] + (acc === 1 ? '#' : acc === -1 ? 'b' : '');
      const odd = Math.abs(acc) > 1 || ['E#', 'B#', 'Cb', 'Fb'].includes(name);
      out[pc] = odd ? niceNote(pc, flats) : pretty(name);
    }
    return out;
  }

  // Other ways people write chord types
  const TYPE_ALIAS = { maj: '', major: '', min: 'm', minor: 'm', '-': 'm', M7: 'maj7', 'Δ': 'maj7', min7: 'm7', '-7': 'm7',
    dom7: '7', sus: 'sus4', '2': 'sus2', '4': 'sus4', o: 'dim', '°': 'dim', o7: 'dim7', '°7': 'dim7', '+': 'aug',
    'ø': 'm7b5', m7b5: 'm7b5', 'm7♭5': 'm7b5', 'min7b5': 'm7b5', add2: 'add9', '7sus': '7sus4' };
  /**
   * A chord name as someone types it: "Am7", "f#m", "Bb", "C maj7".
   * Returns { root, type, flats } – type is null when only the note was given
   * or the rest isn't a chord type this book knows – or null if it isn't a chord name at all.
   */
  function parseChordName(text) {
    const m = /^\s*([A-Ga-g])\s*([#♯b♭]?)\s*(.*?)\s*$/.exec(String(text));
    if (!m) return null;
    const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] ? -1 : 0;
    const root = mod(LETTER_PC[LETTERS.indexOf(m[1].toUpperCase())] + acc);
    const rest = m[3].replace(/\s+/g, '').replace(/♭/g, 'b').replace(/♯/g, '#');
    const lower = rest.toLowerCase();
    // "M7" (capital) means major 7th, "m7" minor 7th – so the exact spelling is tried first
    const type = rest in CHORD_TYPES ? rest : rest in TYPE_ALIAS ? TYPE_ALIAS[rest]
      : lower in CHORD_TYPES ? lower : lower in TYPE_ALIAS ? TYPE_ALIAS[lower] : null;
    return { root, type: rest === '' ? null : type, flats: acc < 0, unknown: rest !== '' && type === null };
  }

  const chordName = (root, type, flats) => niceNote(root, flats) + (TYPE_SYMBOL[type] ?? type);
  const chordPcs = (root, type) => CHORD_TYPES[type].iv.map(i => mod(root + i));

  /* ---------- Roman numerals: chords described by their position in the key ---------- */
  const ROMAN = { I: 0, II: 2, III: 4, IV: 5, V: 7, VI: 9, VII: 11 };

  function parseRoman(tok) {
    const m = tok.match(/^([b#]?)(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(.*)$/);
    if (!m) throw new Error('Bad chord symbol: ' + tok);
    const [, acc, num, suf] = m;
    const deg = mod(ROMAN[num.toUpperCase()] + (acc === 'b' ? -1 : acc === '#' ? 1 : 0));
    const lower = num === num.toLowerCase();
    let type;
    switch (suf) {
      case '': type = lower ? 'm' : ''; break;
      case '7': type = lower ? 'm7' : '7'; break;
      case '9': type = lower ? 'm9' : '9'; break;
      case '6': type = lower ? 'm6' : '6'; break;
      case '°': type = 'dim'; break;
      case '°7': type = 'dim7'; break;
      case 'ø': type = 'm7b5'; break;
      default: type = suf;
    }
    if (!CHORD_TYPES[type]) throw new Error('Unknown chord type in ' + tok);
    return { deg, type, roman: tok };
  }
  const prettyRoman = r => r.replace(/^b/, '♭').replace(/^#/, '♯');

  /** "I7 IV7 ii7/V7" → bars separated by spaces, "/" splits a bar in half */
  function parseProgression(str) {
    const chords = [], bars = [];
    let beat = 0;
    str.trim().split(/\s+/).forEach(bar => {
      const parts = bar.split('/');
      const len = 4 / parts.length;
      const idx = [];
      parts.forEach(p => {
        idx.push(chords.length);
        chords.push({ ...parseRoman(p), start: beat, beats: len });
        beat += len;
      });
      bars.push(idx);
    });
    return { chords, bars, totalBeats: beat };
  }

  /* ---------- Scales ---------- */
  const SCALES = {
    minorPent: { name: 'Minor pentatonic', iv: [0, 3, 5, 7, 10], short: 'The rock & blues workhorse',
      desc: 'Only 5 notes and almost none of them sound wrong. Start here: noodle around and end your phrases on an orange note.' },
    blues: { name: 'Blues scale', iv: [0, 3, 5, 6, 7, 10], base: 'minorPent', short: 'Minor pentatonic + one “blue note”',
      desc: 'The minor pentatonic plus one spicy extra note (the ♭5). Slide through the blue note – don’t park on it.' },
    majorPent: { name: 'Major pentatonic', iv: [0, 2, 4, 7, 9], short: 'Happy, sweet, country-ish',
      desc: '5 safe notes that sound bright and happy. Great over major chords in pop, country, reggae and soul.' },
    majorBlues: { name: 'Major blues', iv: [0, 2, 3, 4, 7, 9], base: 'majorPent', short: 'Major pentatonic + bluesy ♭3',
      desc: 'Major pentatonic with one extra note – slide from it into the next note up for that country / soul twang.' },
    major: { name: 'Major scale', iv: [0, 2, 4, 5, 7, 9, 11], short: 'Do-re-mi',
      desc: 'All 7 notes of a major key. More notes = more melody options. The 4th and 7th are “passing” notes – move on from them quickly.' },
    minor: { name: 'Natural minor', iv: [0, 2, 3, 5, 7, 8, 10], short: 'Sad & dramatic',
      desc: 'All 7 notes of a minor key. Emotional, epic, dark – ballads and metal love it.' },
    dorian: { name: 'Dorian', iv: [0, 2, 3, 5, 7, 9, 10], short: 'Minor, but cool & funky',
      desc: 'Minor pentatonic plus two notes. The brighter 6th gives the funky, Latin-rock flavour.' },
    mixolydian: { name: 'Mixolydian', iv: [0, 2, 4, 5, 7, 9, 10], short: 'Major with a bluesy 7th',
      desc: 'A major scale with a lowered 7th. Fits dominant-7 chords – classic rock, jam bands, funk.' },
    harmonicMinor: { name: 'Harmonic minor', iv: [0, 2, 3, 5, 7, 8, 11], short: 'Spanish, exotic',
      desc: 'Natural minor with a raised 7th – that big jump gives the Spanish / neo-classical drama.' },
    phrygian: { name: 'Phrygian', iv: [0, 1, 3, 5, 7, 8, 10], short: 'Dark & menacing',
      desc: 'Minor with a creepy ♭2 right next to the root. Metal riffs love it.' },
  };

  /* ---------- Picking patterns ----------
     8 steps per bar (1 & 2 & 3 & 4 &). Each step names the strings to pluck,
     relative to the chord, so one pattern fits every chord:
       B = bass note (the root on the lowest string that has it)
       b = alternate bass (another low string, for the thumb to swap to)
       3 2 1 = the G, B and high e strings
       + = together (a "pinch"), - = nothing  */
  const PICKING = {
    arp: { name: 'Up & down', steps: 'B 3 2 1 2 3 2 3',
      desc: 'Thumb on the bass, then roll up the three thin strings and back down. Sounds good on almost anything.' },
    ballad: { name: 'Ballad', steps: 'B 3 2 3 1 3 2 3',
      desc: 'A gentle rolling pattern for slow songs – the G string keeps coming back like a heartbeat.' },
    travis: { name: 'Travis', steps: 'B 2 b 1 B 2 b 1',
      desc: 'Your thumb swaps between two bass strings on every beat, your fingers pluck in between. The country and folk classic – start slowly!' },
    pinch: { name: 'Pinch', steps: 'B+1 3 2 3 b+1 3 2 3',
      desc: 'Thumb and ring finger pluck at the same time (“pinch”) at the start of each half bar, then the inner strings roll.' },
    thumb: { name: 'Steady thumb', steps: 'B 2 B 1 B 2 B 1',
      desc: 'Your thumb hits the bass on every beat like a drum, your fingers add the high notes in between. Old-school blues.' },
    chord: { name: 'Bass & chord', steps: 'B - 3+2+1 - b - 3+2+1 -',
      desc: 'A bass note, then pluck the three thin strings together. Bouncy – great for jazz, reggae and soul.' },
  };
  // The pattern each style suggests first
  const GENRE_PICK = {
    blues: 'thumb', rock: 'ballad', pop: 'arp', jazz: 'chord', funk: 'pinch', reggae: 'chord',
    country: 'travis', metal: 'ballad', spanish: 'pinch', soul: 'arp', folk: 'travis',
  };

  /* ---------- Genres ----------
     strum:  16 steps per bar (1 e & a 2 e & a …)
             D = down, U = up, X = short stab, x = muted scratch, P = palm-muted chug,
             B = bass note of the chord, b = alternate bass note, - = nothing
     drums:  k kick, s snare, h hi-hat, r ride, c clap, m shaker  (X loud, x normal, g ghost)
     bass:   R root, 3 third, 5 fifth, 6 sixth, 7 seventh, 8 octave, A approach note
     licks:  "string:fret" relative to the root on the low E string (string 1 = high e),
             b bend, p pull-off, h hammer-on, m palm mute, _ hold, - rest, + = together  */
  const GENRES = [
    {
      id: 'blues', name: 'Blues', color: '#4b8bf5', tag: 'Laid-back shuffle', key: 9, minor: false, bpm: 92,
      feel: 'Relaxed, a bit sad, very groovy. The same 12 bars repeat over and over – the perfect training ground.',
      scales: ['minorPent', 'blues', 'majorPent', 'mixolydian'],
      progressions: [
        { name: '12-bar blues', bars: 'I7 I7 I7 I7 IV7 IV7 I7 I7 V7 IV7 I7 V7',
          note: 'The most famous progression in popular music: 4 bars home, 2 bars away, 2 bars home, then the V–IV–I “turnaround”.' },
        { name: 'Quick-change blues', bars: 'I7 IV7 I7 I7 IV7 IV7 I7 I7 V7 IV7 I7 V7',
          note: 'Same as the 12-bar, but it visits the IV chord already in bar 2.' },
        { name: '8-bar blues', bars: 'I7 V7 IV7 IV7 I7 V7 I7 V7', note: 'A shorter blues – the changes come faster.' },
        { name: 'Minor blues', bars: 'i7 i7 i7 i7 iv7 iv7 i7 i7 bVI7 V7 i7 V7', minor: true,
          scales: ['minorPent', 'blues', 'minor', 'dorian'], note: 'The darker, moodier version of the 12-bar.' },
      ],
      groove: { swing: true, strum: 'D-U-D-U-D-U-D-U-',
        drums: { k: 'x-------x-------', s: '----x-------x---', h: 'x-x-x-x-x-x-x-x-' }, bass: 'R-3-5-6-7-6-5-3-' },
      licks: [
        { name: 'The classic bend', s: '2:3b _ 2:3 1:0 2:3 2:0 3:2 3:0 4:2 _ _ _',
          note: 'Bend the first note up until it reaches the pitch of the note 2 frets higher. Ends on the home note.' },
        { name: 'Blue-note run', s: '1:3 1:0 2:3 2:0 3:3 3:2 3:0 4:2 _ _ _',
          note: 'Walks down the blues scale and passes the spicy blue note on the G string.' },
      ],
      tips: [
        'Count to 12! After 4 bars of the home chord, the music moves to the IV chord – soon you’ll feel it coming.',
        'Use the <b>minor</b> pentatonic even though the chords are major – that rub IS the blues sound.',
        'Leave space. Play a short phrase, then wait – like question and answer.',
        'When the V chord arrives (bar 9) the round is about to start over. Try landing on an orange note in bar 11.',
      ],
    },
    {
      id: 'rock', name: 'Rock', color: '#ef4f4f', tag: 'Driving 8ths', key: 9, minor: false, bpm: 120,
      feel: 'Loud, straight and confident. Simple chords, played with lots of energy.',
      scales: ['minorPent', 'majorPent', 'mixolydian', 'blues'],
      progressions: [
        { name: 'Classic rock (I–♭VII–IV)', bars: 'I bVII IV I', note: 'The “borrowed” ♭VII chord gives that big rock-anthem sound.' },
        { name: 'Three-chord rock', bars: 'I IV V IV', note: 'The holy trinity of rock: I, IV and V.' },
        { name: 'Power chords', bars: 'I5 bVI5 bVII5 I5', scales: ['minorPent', 'blues', 'minor'],
          note: 'Only 2–3 notes per chord – easy to play, sounds massive.' },
        { name: 'Bluesy riff rock', bars: 'I bIII IV I', scales: ['minorPent', 'blues'], note: 'The ♭III chord adds a gritty, bluesy colour.' },
      ],
      groove: { swing: false, strum: 'D-D-D-D-D-D-D-D-',
        drums: { k: 'x-------x-x-----', s: '----x-------x---', h: 'x-x-x-x-x-x-x-x-' }, bass: 'R-R-R-R-R-R-R-R-' },
      licks: [
        { name: 'Pull-off cascade', s: '1:3p 1:0 2:3p 2:0 1:3p 1:0 2:3p 2:0 3:2 3:0 4:2 _ _ _',
          note: 'Pick the first note, then pull your finger off to sound the second one without picking.' },
        { name: 'Chug riff', s: '6:0+5:2 _ 6:0m 6:0m 6:-2+5:0 _ 5:0+4:2 _ 6:0+5:2 _ 6:0m 6:0m 6:3+5:5 _ 6:5+5:7 _',
          note: 'Power chords plus palm-muted chugs (PM = rest your picking hand lightly on the strings).' },
      ],
      tips: [
        'Rock rhythm = consistency. Keep your strumming hand going down in steady 8th notes.',
        'Power chords (“5” chords) need just two fingers: the root on the E or A string plus the note two frets higher on the next string.',
        'Over major rock chords, try BOTH pentatonics: minor for grit, major for a happier sound.',
        'Repeat a lick three times, then change the ending – instant rock solo.',
      ],
    },
    {
      id: 'pop', name: 'Pop', color: '#f06aa8', tag: 'Catchy & bright', key: 7, minor: false, bpm: 100,
      feel: 'Happy, catchy, singable. Four chords that loop – you know this sound from the radio.',
      scales: ['majorPent', 'major'],
      progressions: [
        { name: 'The four chords (I–V–vi–IV)', bars: 'I V vi IV', note: 'Probably used in more hit songs than any other progression.' },
        { name: 'Emotional (vi–IV–I–V)', bars: 'vi IV I V', note: 'The same 4 chords, but starting on the sad one – instantly more emotional.' },
        { name: '50s doo-wop (I–vi–IV–V)', bars: 'I vi IV V', note: 'Retro, sweet and romantic.' },
        { name: 'Royal road (IV–V–iii–vi)', bars: 'IVmaj7 V iii7 vi', note: 'Very popular in J-pop and anime songs – yearning and dramatic.' },
      ],
      groove: { swing: false, strum: 'D---D-U---U-D-U-',
        drums: { k: 'x-----x-x-------', s: '----x-------x---', h: 'x-x-x-x-x-x-x-x-' }, bass: 'R-----R---R-5---' },
      licks: [
        { name: 'Sweet descent', s: '1:2 1:0 2:2 2:0 3:1 3:-1 4:2 _ _ _', note: 'Walks down the major pentatonic and lands on the home note.' },
        { name: 'Little hook', s: '3:-1 3:1 2:0 _ 3:1 3:-1 4:2 _', note: 'A short, singable phrase – try repeating it over every chord.' },
      ],
      tips: [
        'The famous “down, down-up, up-down-up” strum fits almost every pop song.',
        'Can’t change chords fast enough? Strum the open strings while your hand moves – nobody will notice.',
        'Hum a melody, then try to find it on the blue dots of the fretboard.',
        'Major pentatonic = the minor pentatonic shape moved 3 frets down. One shape, two moods!',
      ],
    },
    {
      id: 'jazz', name: 'Jazz', color: '#f5a524', tag: 'Swing & 7th chords', key: 0, minor: false, bpm: 120,
      feel: 'Sophisticated and swinging, with colourful 7th chords. The chords change quickly – follow the green chord notes.',
      scales: ['major', 'majorPent'],
      progressions: [
        { name: 'ii–V–I', bars: 'ii7 V7 Imaj7 Imaj7', note: 'THE building block of jazz: tension (V7) resolving to home (Imaj7).' },
        { name: 'Turnaround (I–vi–ii–V)', bars: 'Imaj7 vi7 ii7 V7', note: 'Loops endlessly – used to get back to the top of a song.' },
        { name: 'Minor ii–V–i', bars: 'iiø V7 i7 i7', minor: true, scales: ['minor', 'harmonicMinor', 'minorPent'],
          note: 'The darker, minor-key version.' },
        { name: 'Jazz blues', bars: 'I7 IV7 I7 v7/I7 IV7 #iv°7 I7 VI7 ii7 V7 I7/VI7 ii7/V7',
          scales: ['mixolydian', 'blues', 'majorPent'], note: 'A 12-bar blues with extra jazz chords. Bars with two chords switch halfway through.' },
      ],
      groove: { swing: true, strum: 'X---X---X---X---', drumVol: 0.85,
        drums: { r: 'x---x-x-x---x-x-', h: '----x-------x---', k: 'g---g---g---g---' }, bass: 'R---3---5---A---' },
      licks: [
        { name: 'Maj7 arpeggio', s: '6:0 6:4 5:2 4:1 3:1 4:4 4:1 4:2 _ _', note: 'Plays the notes of the home chord, then circles back to the root – very jazzy.' },
        { name: 'Scale run to the 3rd', s: '3:2 3:1 4:4 4:2 4:1 5:4 5:2 5:0 6:4 _ _', note: 'Ends on the 3rd of the home chord – a sweeter landing than the root.' },
      ],
      tips: [
        'Swing feel: play 8th notes long-short, long-short (“doo-ba doo-ba”).',
        'Every chord has its own green notes on the fretboard – try hitting one on beat 1 of each bar.',
        'Fast chord changes? Start by playing just the root note of each chord.',
        'The V7 chord sounds tense; the Imaj7 after it feels like coming home. Enjoy that release!',
      ],
    },
    {
      id: 'funk', name: 'Funk', color: '#16b981', tag: 'Tight 16th groove', key: 4, minor: true, bpm: 100,
      feel: 'It’s all about rhythm! One or two chords, tight muted strumming and a groove that makes you move.',
      scales: ['minorPent', 'dorian'],
      progressions: [
        { name: 'One-chord groove', bars: 'i7 i7 i7 i7', note: 'Just one chord – focus completely on the rhythm.' },
        { name: 'Dorian vamp (i7–IV9)', bars: 'i7 i7 IV9 IV9', note: 'The classic funk two-chord vamp.' },
        { name: 'Dominant funk', bars: 'I9 I9 IV9 I9', minor: false, scales: ['minorPent', 'mixolydian'],
          note: 'Funky 9th chords – the classic 60s/70s funk sound.' },
      ],
      groove: { swing: false, strum: 'DxUxxUDxDxUxxUxU',
        drums: { k: 'x--x--x---x-----', s: '----X--g-g--X--g', h: 'xgxgxgxgxgxgxgxg' }, bass: 'R--R--8---R-7-5-' },
      licks: [
        { name: 'Funky minor riff', s: '4:2 - 4:2 3:0 - 3:2 3:0 4:2', note: 'Short, punchy notes. The rests are as important as the notes!' },
        { name: 'Dorian sweet spot', s: '2:0 2:2 2:0 3:2 - 3:2 3:0 4:2 _', note: 'Uses the special Dorian note (the 6th) – that’s the bright, funky minor flavour.' },
      ],
      tips: [
        'Mute the strings with your fretting hand and keep strumming 16ths – the ✕ scratches are the secret sauce.',
        'Your strumming hand never stops: down on every beat, up in between – even when you don’t hit the strings.',
        'Play less! In funk a few tight notes beat a fast solo.',
        'Dorian = minor pentatonic + 2 extra notes. The 6th makes it funky.',
      ],
    },
    {
      id: 'reggae', name: 'Reggae', color: '#9ccc3d', tag: 'Off-beat chops', key: 7, minor: false, bpm: 76,
      feel: 'Relaxed and bouncy. The guitar plays short chops between the beats while the bass carries the melody.',
      scales: ['majorPent', 'major'],
      progressions: [
        { name: 'Roots (I–IV)', bars: 'I I IV IV', note: 'Two chords, endless groove.' },
        { name: 'Island pop (I–V–vi–IV)', bars: 'I V vi IV', note: 'The pop progression with a reggae bounce.' },
        { name: 'Minor roots (i–♭VII)', bars: 'i i bVII bVII', minor: true, scales: ['minorPent', 'minor', 'dorian'],
          note: 'Dark and hypnotic.' },
      ],
      groove: { swing: false, strum: '--X---X---X---X-',
        drums: { k: '--------x-------', s: '--------x-------', h: 'x-x-x-x-x-x-x-x-' }, bass: 'R---R-5-----3-5-' },
      licks: [
        { name: 'Easy melody', s: '2:0 2:2 1:0 _ 2:2 2:0 3:1 _', note: 'Laid-back and simple. Play a little behind the beat.' },
        { name: 'Bass-line melody', s: '6:0 - 6:0 5:-1 5:2 _ 5:-1 6:2', note: 'Reggae bass lines are melodies – try this one on your low strings.' },
      ],
      tips: [
        'Strum only on the “&” – between the beats. Say “1 AND 2 AND” and hit the chord on every AND.',
        'Keep the chops short: relax your fretting fingers right after each strum to stop the sound.',
        'Lay back! Reggae feels best slightly behind the beat.',
        'Major pentatonic works over most reggae – keep the solo sparse and sunny.',
      ],
    },
    {
      id: 'country', name: 'Country', color: '#d58a4a', tag: 'Boom-chicka', key: 7, minor: false, bpm: 112,
      feel: 'Warm, honest, story-telling. Bass note, then strum: “boom-chicka, boom-chicka”.',
      scales: ['majorPent', 'majorBlues', 'major'],
      progressions: [
        { name: 'Classic country', bars: 'I I IV IV V V I I', note: 'Simple and strong – each chord gets two bars.' },
        { name: 'Two-step', bars: 'I IV I V', note: 'Quicker changes for dancing.' },
        { name: 'Sweet sadness (I–I7–IV–iv)', bars: 'I I7 IV iv', note: 'The minor iv chord adds a bittersweet, teary-eyed moment.' },
      ],
      groove: { swing: false, strum: 'B---D-U-b---D-U-',
        drums: { k: 'x-------x-------', s: '----x-------x---', h: 'x-x-x-x-x-x-x-x-' }, bass: 'R-------5-------' },
      licks: [
        { name: 'Chicken pickin’', s: '3:-1 3:1 4:2 3:-1 2:0 2:2 1:0 _ _', note: 'Bouncy major pentatonic run – snap the notes!' },
        { name: 'Walk-up run', s: '4:-1 4:2 3:-1 3:1 2:0 2:2 1:0 1:2 1:0 _ _', note: 'Climbs up the major pentatonic and settles on home.' },
      ],
      tips: [
        'Boom-chicka: pick the lowest note of the chord (boom), then strum the rest (chicka).',
        'Alternate the bass note: one string on beat 1, a different string on beat 3.',
        'Major pentatonic + a quick slide from the ♭3 into the 3 (the major blues scale) = instant country twang.',
        'Country solos love “double-stops”: two neighbouring strings played together.',
      ],
    },
    {
      id: 'metal', name: 'Metal', color: '#8b5cf6', tag: 'Heavy gallop', key: 4, minor: true, bpm: 140,
      feel: 'Heavy, dark and powerful. Palm-muted power chords on the low strings and the dark minor scale.',
      scales: ['minor', 'minorPent', 'phrygian', 'harmonicMinor'],
      progressions: [
        { name: 'Epic (i–♭VI–♭VII–i)', bars: 'i5 bVI5 bVII5 i5', note: 'The heroic metal progression.' },
        { name: 'Dark (i–♭II)', bars: 'i5 i5 bII5 i5', scales: ['phrygian', 'minor', 'minorPent'],
          note: 'The ♭II is just one fret above home – super dark and menacing.' },
        { name: 'Gallop (i–♭VII–♭VI–♭VII)', bars: 'i5 bVII5 bVI5 bVII5', note: 'Galloping rhythm over a descending line.' },
        { name: 'Epic minor chords', bars: 'i bVI bIII bVII', note: 'Full chords for the big, epic chorus.' },
      ],
      groove: { swing: false, strum: 'P-PPP-PPP-PPP-PP',
        drums: { k: 'x-xxx-xxx-xxx-xx', s: '----X-------X---', r: 'x---x---x---x---' }, bass: 'R-RRR-RRR-RRR-RR' },
      licks: [
        { name: 'Gallop riff', s: '6:0m 6:0m 6:0m 6:3 6:0m 6:0m 6:5 6:6 6:5 6:3 _ _', note: 'Palm-mute the low notes (PM), let the higher ones ring.' },
        { name: 'Minor scale run', s: '1:3 1:2 1:0 2:3 2:1 2:0 3:2 3:0 3:-1 4:2 _ _', note: 'A run down the natural minor scale – start slow!' },
      ],
      tips: [
        'Palm mute: rest the edge of your picking hand on the strings right next to the bridge. Chug!',
        'Power chords are your best friend – two fingers, then move the same shape around.',
        'Pick everything downwards for that tight, aggressive sound.',
        'The ♭5 (one fret above the 4th) is the “evil” note – use it for spooky riffs.',
      ],
    },
    {
      id: 'spanish', name: 'Spanish', color: '#d36bf0', tag: 'Flamenco flavour', key: 9, minor: true, bpm: 104,
      feel: 'Passionate and dramatic. The famous descending “Andalusian” chords and an exotic scale.',
      scales: ['harmonicMinor', 'minor', 'minorPent'],
      progressions: [
        { name: 'Andalusian cadence', bars: 'i bVII bVI V', note: 'Four chords stepping down – the sound of Spain.' },
        { name: 'Spanish vamp', bars: 'i iv V i', note: 'Minor home, then the major V chord pulls you back with drama.' },
        { name: 'Rumba loop', bars: 'i i bVII bVII bVI bVI V V', note: 'The Andalusian cadence, slower – two bars per chord.' },
      ],
      groove: { swing: false, strum: 'D-DUx-DUD-DUx-DU',
        drums: { k: 'x-----x-x-----x-', c: '----x-------x---', m: 'x-xxx-xxx-xxx-xx' }, bass: 'R-----5-R-----5-' },
      licks: [
        { name: 'Andalusian descent', s: '1:0 2:3 2:1 2:0 2:1 2:0 3:-1 3:-4 3:-3 _ _', note: 'Ends with the exotic raised 7th leading home.' },
        { name: 'Low-string drama', s: '5:2 5:3 5:2 6:3 6:2 6:0 _ _', note: 'The half-step between the 5th and the ♭6 sounds instantly Spanish.' },
      ],
      tips: [
        'Over the major V chord, use harmonic minor – its raised 7th matches that chord.',
        'Rumba strum: down, down-up, mute, down-up – then repeat.',
        'Half-steps (notes one fret apart) are the secret of the Spanish sound.',
        'Slow it down: drama works better with space than with speed.',
      ],
    },
    {
      id: 'soul', name: 'Soul & R&B', color: '#22b8cf', tag: 'Smooth 7th chords', key: 2, minor: false, bpm: 84,
      feel: 'Warm, smooth and silky. Lush 7th chords with lots of space.',
      scales: ['majorPent', 'major', 'mixolydian'],
      progressions: [
        { name: 'Neo-soul vamp (Imaj7–IVmaj7)', bars: 'Imaj7 Imaj7 IVmaj7 IVmaj7', note: 'Two dreamy chords – just float over them.' },
        { name: 'Smooth ii–V', bars: 'ii7 V7 Imaj7 vi7', note: 'A soulful cousin of the jazz ii–V–I.' },
        { name: 'Descending soul', bars: 'IVmaj7 iii7 ii7 Imaj7', note: 'Stepping gently down to home.' },
      ],
      groove: { swing: false, strum: 'D-----D---U-X---', drumVol: 0.85,
        drums: { k: 'x------xx-x-----', s: '----x-------x---', h: 'x-x-x-x-x-x-x-x-' }, bass: 'R------8--5-R---' },
      licks: [
        { name: 'Smooth phrase', s: '2:2 2:0 3:1 2:0 _ 3:-1 4:2 _ _', note: 'Slide gently between the notes – soul is about feeling.' },
        { name: 'Arpeggio climb', s: '5:-1 5:2 4:-1 4:2 3:-1 3:1 4:2 _ _', note: 'Climbs through the major pentatonic, then sinks back home.' },
      ],
      tips: [
        'Strum softly and let the 7th chords ring – they sound lush on their own.',
        'Try playing only the top 3–4 strings of each chord for a lighter R&B sound.',
        'Major pentatonic is your safe zone; add the major 7th from the major scale for extra sweetness.',
        'Space is part of the groove – rest more than you think.',
      ],
    },
    {
      id: 'folk', name: 'Folk', color: '#c9a227', tag: 'Campfire strumming', key: 2, minor: false, bpm: 92,
      feel: 'Honest and simple – open chords, steady strumming, singing around the campfire.',
      scales: ['majorPent', 'major'],
      progressions: [
        { name: 'Campfire (I–IV–V–I)', bars: 'I IV V I', note: 'Three chords and the truth.' },
        { name: 'Storyteller', bars: 'I V vi iii IV I IV V', note: 'An 8-bar journey, like a classical canon.' },
        { name: 'Minor folk (i–♭VII–♭VI–♭VII)', bars: 'i bVII bVI bVII', minor: true, scales: ['minorPent', 'minor', 'dorian'],
          note: 'Old-world, Celtic-sounding minor loop.' },
      ],
      groove: { swing: false, strum: 'D---D-U---U-D-U-', drumVol: 0.6,
        drums: { k: 'x-------x-------', s: '----x-------x---', m: 'xxxxxxxxxxxxxxxx' }, bass: 'R-------5-------' },
      licks: [
        { name: 'Simple melody', s: '4:2 3:-1 3:1 2:0 3:1 3:-1 4:2 _ _', note: 'Hum it while you play – folk is all about melody.' },
        { name: 'Bass walk-up', s: '6:0 _ 6:2 5:-1 5:0 _ _ _', note: 'Walk up from the I chord to the IV chord on the bass strings – a classic folk move.' },
      ],
      tips: [
        'Use a capo! It lets you play easy open chord shapes in any key.',
        'Keep your strumming hand swinging down-up like a pendulum – only touch the strings when the pattern says so.',
        'If a chord is too hard, play just the top 3 strings of it.',
        'Hum along – your voice will find the notes of the major pentatonic naturally.',
      ],
    },
  ];

  /* ---------- Chord families for the circle of fifths & the progression builder ---------- */
  const FAMILY = {
    major: [
      { r: 'I', mood: 'Home. Stable, finished.' }, { r: 'ii', mood: 'Soft, gently moving' },
      { r: 'iii', mood: 'Dreamy, a bit sad' }, { r: 'IV', mood: 'Warm, open, going somewhere' },
      { r: 'V', mood: 'Tension – pulls you back home' }, { r: 'vi', mood: 'The sad twin of home' },
      { r: 'vii°', mood: 'Very tense – use sparingly' },
    ],
    minor: [
      { r: 'i', mood: 'Home. Sad, serious.' }, { r: 'ii°', mood: 'Tense, dark' },
      { r: 'bIII', mood: 'Bright, hopeful moment' }, { r: 'iv', mood: 'Deep, moody' },
      { r: 'v', mood: 'Soft tension' }, { r: 'bVI', mood: 'Big, epic, warm' },
      { r: 'bVII', mood: 'Heroic, rock-ish' },
    ],
    majorExtra: [
      { r: 'V7', mood: 'Stronger pull home' }, { r: 'bVII', mood: 'Rock “borrowed” chord' },
      { r: 'iv', mood: 'Bittersweet borrowed minor' }, { r: 'I7', mood: 'Bluesy home, leads to IV' },
      { r: 'II7', mood: 'Bright surprise, leads to V' },
    ],
    minorExtra: [
      { r: 'V', mood: 'Spanish pull back home' }, { r: 'V7', mood: 'Strongest pull home' },
      { r: 'bII', mood: 'Dark, Spanish / metal' }, { r: 'IV', mood: 'Dorian brightness' },
    ],
  };

  const FAMOUS = [
    { name: 'I – V – vi – IV', p: 'I V vi IV', note: 'The pop progression – thousands of hits' },
    { name: 'vi – IV – I – V', p: 'vi IV I V', note: 'Same chords, more emotional' },
    { name: 'I – vi – IV – V', p: 'I vi IV V', note: '1950s doo-wop' },
    { name: 'I – IV – V – IV', p: 'I IV V IV', note: 'Three-chord rock & folk' },
    { name: 'ii – V – I', p: 'ii7 V7 Imaj7 Imaj7', note: 'The jazz building block' },
    { name: 'I – ♭VII – IV – I', p: 'I bVII IV I', note: 'Classic rock' },
    { name: 'i – ♭VII – ♭VI – V', p: 'i bVII bVI V', note: 'Spanish / Andalusian', minor: true },
    { name: 'i – ♭VI – ♭III – ♭VII', p: 'i bVI bIII bVII', note: 'Epic minor', minor: true },
  ];

  /* ---------- Licks ---------- */
  function parseLick(str, key) {
    const raw = str.trim().split(/\s+/).map(tok => {
      if (tok === '_') return { hold: true };
      if (tok === '-') return { rest: true };
      const notes = tok.split('+').map(n => {
        const m = n.match(/^(\d):(-?\d+)([bphm]*)$/);
        if (!m) throw new Error('Bad lick note ' + n);
        return { str: 6 - Number(m[1]), off: Number(m[2]), tech: m[3] };
      });
      return { notes };
    });
    const offs = raw.flatMap(s => (s.notes || []).map(n => n.off));
    const mn = Math.min(...offs), mx = Math.max(...offs);
    let r = mod(key - 4); // root fret on the low E string
    if (r + mn < 0) r += 12;
    if (r + mx > 17 && r - 12 + mn >= 0) r -= 12;
    return raw.map(s => {
      if (!s.notes) return s;
      const notes = s.notes.map(n => {
        const fret = r + n.off;
        return { str: n.str, fret, midi: OPEN[n.str] + fret, bend: n.tech.includes('b'),
          pull: n.tech.includes('p'), hammer: n.tech.includes('h'), palm: n.tech.includes('m') };
      });
      return { notes, palm: notes.some(n => n.palm) };
    });
  }

  return {
    SHARP, FLAT, OPEN, STRING_NAMES, INTERVAL, DEGREE_COLOR, ROLE, CHORD_TYPES, TYPE_ORDER, SCALES, GENRES, FAMILY, FAMOUS,
    PICKING, GENRE_PICK,
    mod, useFlats, pretty, noteName, niceNote, chordName, chordSpelling, parseChordName, chordPcs, simplify, parseRoman, prettyRoman,
    parseProgression, parseLick,
  };
})();
