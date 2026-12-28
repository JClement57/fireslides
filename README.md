# Fireslides

Chord sheets and lyrics for in-person worship nights. Keep your songs in one place, plan a night, and share it with a QR code so everyone is on the same song in the same key.

## What it does

- **Song library:** paste a chord sheet written in letters or Nashville numbers, and the chords line up with the words. You can adjust any that land in the wrong place.
- **Any key:** transpose a song, switch between letters and numbers, or show capo shapes.
- **Setlists:** put songs in order and choose a key for each.
- **Live rooms:** people join by QR code or room code, without needing an account. Musicians see chords and words; singers see only words.
- **Add songs live:** musicians in the room can add songs from their own library or anyone else's who is signed in and playing.

It is a small personal project, meant for a group that knows each other rather than as a public service. [SPEC.md](SPEC.md) describes how everything should behave.

## Run it

Needs Node 24 or newer.

```bash
git clone https://github.com/JClement57/fireslides.git
cd fireslides
npm install
npm run build
npm start
```

Open http://localhost:3000. Phones on the same Wi-Fi can scan a room's QR code; your computer's firewall may ask you to allow connections.

| Command | What it does |
|---|---|
| `npm run dev` | Development server with live reload |
| `npm test` | Chord, account and room tests |
| `npm run typecheck` | Type check |

Settings are environment variables:

| Setting | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `DB_PATH` | `data/app.db` | Database file. Back this up |
| `PUBLIC_URL` | none | The public address, such as `https://songs.example.com`. Used in QR codes; set it when running behind an https proxy |

Browsers only allow keeping the screen awake over https (or localhost), so phones joining over plain Wi-Fi will dim as usual.

## How it is built

- **Server:** Node running TypeScript directly, Express, `ws` for live rooms, Node's built-in SQLite. Run it as a single process, because live rooms are held in memory (and saved to the database, so a restart does not end them).
- **Client:** React, built with Vite.
- **`shared/`:** chord logic used by both. `music.ts` handles keys and conversion, `parse.ts` reads pasted text, `sheet.ts` holds the song format and edits.

## Decisions

- There is no online song search (Iteration 2). It was built and then removed: in December 2026 WorshipCommons was the only suitable source found that permits it. Ultimate Guitar's terms forbid it, and SongSelect's API takes no new partners.
- Chords are stored exactly as entered and converted only for display, so transposing never degrades a song.
- Each chord is anchored to a character in the lyric, not a screen column.
- Singers' devices never receive chords; the server removes them.
- A musician's library is available only while they are connected. If their phone drops off, their songs leave the picker until it reconnects. Songs already queued stay.
- Accounts use email and password. There is no password reset or email verification yet.

## Songs and copyright

No songs are included. Most worship songs are copyrighted, so only add and share ones you have the right to use.

## Licence

[MIT](LICENSE)
