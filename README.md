# Jamming

An interactive guitar book: notes, chords and what fits to play over them –
explained without music theory.

**Live:** https://iam-peter.github.io/jamming/

- **Jam** – pick a style (blues, rock, pop, jazz, funk …) and a key, step
  through the chord progression, see which notes fit on the fretboard.
  Strumming and picking patterns for every style, with a silent light that
  walks through them at the style's tempo, a hint when a **capo**
  would turn the chords into easy open shapes, and **Check my chord**:
  strum and the app tells you, string by string, what to fix.
  **Play along** shows the current and next chord big and moves on when it
  hears you change chords – no fixed tempo. The **Camera coach** finds and follows
  the guitar neck by itself, counts the frets from your hand on the chord,
  watches your fretting hand (Google MediaPipe, on the device) and says which
  finger to move – and with **Listen too** it hears each strum, so a string that
  doesn't ring is traced to the finger that's in the way. On phones with
  Gemini Nano (Settings → Coach), a **coach's voice** sums up each strum in
  one or two friendly sentences – on the phone, from the measured facts only.
- **Tabs & Licks** – the progression (strummed or picked), scale boxes and
  licks as guitar tab.
- **Practice** – how many days in a row and how many minutes you played
  (counted while the app listens; kept on the device only). **My routine**
  is a list of timed steps – tune up, chord changes, strumming, play
  along, solo – that a session walks through, with a timer bar that stays
  on every page. **Chord
  changes**: switch between two chords for one minute while the app counts
  the changes and remembers your best for every pair. **Find the note**
  names a note and a string, listens, and says how many frets up or down
  you are.
- **Tuner** – listens through the microphone and tells you whether each
  string is too low, too high or in tune. Standard tuning, Drop D, half
  step down, DADGAD, Open G and Open D.
- **Learn** – the theory in plain words, and the circle of fifths with a
  builder for your own progressions, which you can save and open again. The **Chord Map** (a Tonnetz) lays all
  major and minor chords out as triangles: neighbours share two notes, so you
  can walk a progression one smooth step at a time, see what stays and what
  moves between chords, get ideas for the next chord, or let “Surprise me”
  walk a path for you. **All Chords** lists every chord type in every key,
  with fingerings; type a name such as Am7 to find a chord, and mark
  favourites with ★.

On a phone the Jam page shows one part at a time (Chord, Fretboard, Rhythm,
Solo) and folds the setup into one line.

It looks and works like an Android app (Material 3): a bottom navigation bar
on phones, a side rail on wide screens, and a **Size** setting under ⚙ that
scales everything. Settings also has a light theme for daylight and a
left-handed mode that mirrors the chord diagrams and the fretboard.

Plain HTML, CSS and JavaScript – no build step. Open `index.html` in a browser.

## Android app

The same web app, wrapped with [Capacitor](https://capacitorjs.com/) 8.
`npm run build` copies `index.html`, `css/` and `js/` into `www/`, which
Capacitor packs into the app; the site at the repo root is untouched, so
GitHub Pages keeps working.

Needs Node 22+ (see `.nvmrc`), a full JDK 21 and the Android SDK. The app
needs Android 8.0 or newer; the coach's voice uses ML Kit's Prompt API
(Gemini Nano via Android's AICore, `CoachPlugin.java`) where the phone has it. Ubuntu's
default Java is only the runtime (no compiler); the JDK bundled with Android
Studio works:

```bash
export JAVA_HOME=/opt/android-studio/jbr
```

```bash
npm install
npm run apk            # debug APK → android/app/build/outputs/apk/debug/
npm run install-phone  # build and install on a phone connected over USB
npm run open           # open the project in Android Studio
```

The app carries MediaPipe's hand tracking so the camera coach works offline:
the build copies the library from `node_modules` and downloads the hand model
once into `.cache/` (8 MB, not committed). The website loads both from the
internet the first time the camera coach starts.

After changing the web files, run `npm run sync` (or one of the above) so
the app picks them up. `npm test` checks the tuner, the chord check, the
picking patterns, the play-along and the camera coach.
