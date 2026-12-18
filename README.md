# Nap Time vs. Playtime — Playhouse Tiny Tunes 🐔⚔️🧸

A vertical 9:16 tug-of-war game for the TikTok LIVE channel **@playhouse1234**.
Cheerful Rooster (**PLAY**, left) vs. Sleepy Teddy Bear (**SLEEP**, right) — the whole nursery
changes with the Mood Meter. Installs as a PWA on iPhone and works offline.

```
index.html      the app shell
styles.css      all visuals
app.js          game logic, sounds, voice, WebSocket hook  (settings are in CONFIG at the top)
manifest.json   PWA manifest (standalone, portrait)
sw.js           service worker (offline + home-screen install)
icons/          app icons
assets/         ← drop rooster.png / bear.png here (optional)
audio/          ← drop A.mp3 … Z.mp3, play.mp3, sleep.mp3 here (optional)
```

---

## 1. Put it online with GitHub Pages

1. Create a new GitHub repository (e.g. `tiny-tunes`) and upload **everything in this folder**
   (keep the folder structure; the `icons`, `assets` and `audio` folders must come along).
2. In the repo go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source: Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
4. After a minute your game is live at `https://YOUR-USERNAME.github.io/tiny-tunes/`.

> File names on GitHub Pages are **case-sensitive**. Use `A.mp3` (capital letter), `rooster.png`, `bear.png`, `play.mp3`, `sleep.mp3`.

## 2. Add it to your iPhone Home Screen

1. Open the GitHub Pages link in **Safari** (it must be Safari, not an in-app browser).
2. Tap the **Share** button → **Add to Home Screen** → **Add**.
3. Launch it from the new **Tiny Tunes** icon — it opens full-screen with no browser bars.
4. Tap **“Tap to Start & Enable Sound”** every time you open it (iOS requires one tap to unlock audio and voice).
5. Turn the volume up and the **silent switch off**. The app keeps the screen awake while it runs.

Updating later: push your changes to GitHub, then close and reopen the app. The service worker is
network-first, so new files normally show up immediately; if something looks stale, fully close the
app (swipe it away) and reopen it while online.

## 3. Test it on your phone (before going live)

Tap the small **⚙️** in the lower-right corner. The test panel gives you:

| Button | What it does |
|---|---|
| `P` / `S` | Same as a viewer typing P or S in chat (+2 by default) |
| `+5 Play` / `+5 Sleep` | Same as a Rose / Ice Cream gift |
| `+25 Play` / `+25 Sleep` | Same as a Super gift (bigger sound, flash, jump) |
| `Reset` | Clears everything: meter, round wins and the P / S press counters |
| `🐔 Call` / `🧸 Call` | Plays the rooster crow / sleepy bear grumble so you can hear them |
| `A`–`Z` | Speaks the letter in the kids voice with a xylophone note; floating letter pops up |
| URL box + **Connect** | Connect to your WebSocket bridge (the URL is remembered) |

A hardware keyboard also works on a computer: press any letter key A–Z.

How the meter works: **left = PLAY (+100)**, **right = SLEEP (−100)**, so each side's pull
matches where its character stands. At either end the round is won: a 4-second jingle plays, a banner
appears, the meter locks for 5 seconds, the round counter goes up, and the meter glides back to 0.

**TikTok safe zones:** the top 12% and bottom 20% hold no game UI. The Mood Meter starts just below the top
zone, and only the small ⚙️ sits just above the bottom zone.

### Press counters (so nobody has to wait for a round to end)

Under the round-wins pill is a second pill that counts **how many times P and S have been pressed**. It is separate from the tug-of-war meter and **never resets between rounds**:

- **☀** total number of **P** presses (chat "P", the `P` test button, or the P key)
- **☾** total number of **S** presses

Each press adds exactly 1, whatever the meter is doing, including while the meter is locked after a round win. Gifts move the meter but do not add to these counters. The numbers pop each time they change and are saved on the phone, so they survive closing the app. Only the **Reset** test button clears them.

### Animal calls

Every **4 points in a row** for the same side (`animalEvery` in `CONFIG`) the rooster crows (PLAY streak) or the sleepy bear grumbles (SLEEP streak), and that character hops. A point for the other side restarts the count. The sounds are built in; drop `rooster.mp3` / `bear.mp3` into `audio/` to use your own.

## 4. Your own characters (optional)

Drop these into the **`assets/`** folder:

- `assets/rooster.png`
- `assets/bear.png`

Use transparent PNGs, roughly **5:6 portrait** (for example 800 × 960 px), character standing with feet near the
bottom edge. They replace the built-in SVG characters automatically — no code changes. They still bounce, grow and
dim with the mood, and the bear still gets the blanket and Zzz bubbles. (The built-in drawn bear also closes its eyes
and puts on a nightcap; a PNG can't do that.) Delete the files to go back to the built-in artwork.

## 5. Your own kids voice (optional)

Without any files, the game uses the iPhone/desktop **Web Speech** voice (pitch 1.45, rate 1.05) plus a Web Audio
marimba chime. For a guaranteed child-friendly voice, record your own and drop MP3s into **`audio/`**:

- `A.mp3` … `Z.mp3` — played when that letter is pressed
- `play.mp3` — played for **P** (and Super Play gifts)
- `sleep.mp3` — played for **S** (and Super Sleep gifts)
- extras, all optional: `super-play.mp3`, `super-sleep.mp3`, `win-play.mp3`, `win-sleep.mp3`, `rooster.mp3` (crow), `bear.mp3` (grumble)

Any file that exists is used; any that doesn't falls back to the built-in voice automatically. You can add just a
few. (`P.mp3` / `S.mp3` also work if `play.mp3` / `sleep.mp3` are missing.) Your browser console may show harmless
404s for files you haven't added.

Built-in letter pronunciations are spelled out phonetically so the voice says “Ay!”, “Bee!”, “See!” … and `P` says
“Playtime!”, `S` says “Sleepy time!”.

## 6. Connecting TikTok LIVE (WebSocket bridge)

The game listens to a WebSocket and understands these JSON messages:

```json
{ "type": "chat", "text": "P" }
{ "type": "chat", "text": "b" }
{ "type": "gift", "team": "play",  "power": 5 }
{ "type": "gift", "team": "sleep", "power": 25 }
{ "type": "gift", "name": "Rose" }
{ "type": "gift", "name": "Ice Cream", "count": 3 }
{ "type": "reset" }
```

- Chat `P` → Play +2, chat `S` → Sleep +2 (change `chatPower` in `CONFIG`); any other single letter just speaks.
  The words “play” and “sleep” also work, and punctuation is ignored (`P!` = `P`).
- `power` ≥ 25 counts as a **Super** gift.
- A gift with only a `name` uses the `giftMap` in `CONFIG` (Rose → Play +5, Ice Cream → Sleep +5). Add more gift names there.
- An array of events in one message is fine.

Connect either way:

- **On the iPhone:** open ⚙️, type your `wss://…` address, tap **Connect**. It's saved and reconnects automatically.
- **Or in code / URL:** `connectTikTokBridge("wss://your-bridge.example.com")`, or open the page with `?bridge=wss://…`.

The connection retries automatically with a growing delay if it drops.

> **Important:** a game served from GitHub Pages is **https**, so the browser only allows **`wss://`** (secure)
> WebSocket addresses — plain `ws://192.168…` will be blocked. Use a tunnel such as Cloudflare Tunnel or ngrok
> to give your local bridge a `wss://` address. The bridge itself is a small server of your own that reads
> TikTok LIVE chat and gifts (for example with a TikTok LIVE connector library) and forwards them in the JSON
> format above.

## 7. Troubleshooting

- **No sound on iPhone:** tap the *Start* button after every launch, raise the volume, switch off the silent switch.
- **Voice isn't very childlike:** voices vary by device and iOS can ignore pitch for some voices. Use the MP3 option above for a guaranteed sound.
- **Characters didn't change:** check the exact lower-case names `assets/rooster.png` and `assets/bear.png`, then fully reopen the app.
- **App looks old after an update:** close it fully and reopen while online.

Made for **Playhouse Tiny Tunes** 🎵
