# Jamming

An interactive guitar book: notes, chords and what fits to play over them –
explained without music theory.

**Live:** https://iam-peter.github.io/jamming/

- **Jam** – pick a style (blues, rock, pop, jazz, funk …) and a key, step
  through the chord progression, see which notes fit on the fretboard.
- **Tabs & Licks** – the progression, scale boxes and licks as guitar tab.
- **All Chords** – every chord type in every key, with fingerings.
- **Circle of Fifths** – chord families, plus a builder for your own progressions.
- **Theory, simply** – the “why”, in plain words.

The **Size** slider in the header scales the whole page.

Plain HTML, CSS and JavaScript – no build step. Open `index.html` in a browser.

## Android app

The same web app, wrapped with [Capacitor](https://capacitorjs.com/) 8.
`npm run build` copies `index.html`, `css/` and `js/` into `www/`, which
Capacitor packs into the app; the site at the repo root is untouched, so
GitHub Pages keeps working.

Needs Node 22+ (see `.nvmrc`), a full JDK 21 and the Android SDK. Ubuntu's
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

After changing the web files, run `npm run sync` (or one of the above) so
the app picks them up.
