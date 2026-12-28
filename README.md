# Fireslides

Chord sheets and lyrics for in-person worship nights. Keep your songs in one place, plan a night, and share it with a QR code so everyone is on the same song in the same key.

## What it does

- **Song library:** paste a chord sheet written in letters or Nashville numbers, and the chords line up with the words. You can adjust any that land in the wrong place. You can also import one or more files: text, ChordPro, Word (.docx), rich text or PDF.
- **Any key:** transpose a song, switch between letters and numbers, or show capo shapes.
- **Works offline:** your songs are kept on each device you sign in on. Changes made without a connection upload by themselves later.
- **Setlists:** put songs in order and choose a key for each.
- **Live rooms:** people join by QR code or room code, without needing an account. Musicians see chords and words; singers see only words, and can suggest songs.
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
| `npm test` | Chord, account, syncing and room tests |
| `npm run typecheck` | Type check |
| `npm run update` | Install the newest tagged release, or a named one |
| `npm run serve` | Run the installed release, with restarts and daily backups |
| `npm run cloud` | Manage the copy on Cloudflare: deploy, update, back up, restore |
| `npm run backup` | Copy the database to `data/backups` |
| `npm run reset-password -- EMAIL` | Set a new password for someone |

To run it for other people:

- **Free on Cloudflare**, with nothing to keep switched on: [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md)
- **On your own computer**, at your own domain: [docs/HOSTING.md](docs/HOSTING.md)

Settings are environment variables. `npm run serve` also reads them from a `.env` file:

| Setting | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `DB_PATH` | `data/app.db` | Database file. Back this up |
| `PUBLIC_URL` | none | The public address, such as `https://songs.example.com`. Used in QR codes. With https, the app accepts connections only from the same computer, where the tunnel or proxy runs |
| `INVITE_CODE` | none | If set, people need it to create an account |
| `HOST` | see above | Network address to listen on |

Browsers only allow offline use and keeping the screen awake over https (or localhost), so phones using a plain Wi-Fi address have neither.

## How it is built

- **Server:** Node running TypeScript directly, Express, `ws` for live rooms, Node's built-in SQLite. Run it as a single process, because live rooms are held in memory (and saved to the database, so a restart does not end them).
- **Client:** React, built with Vite. `library.ts` keeps songs and setlists on the device (IndexedDB) and syncs them; `sw.js` keeps the app itself.
- **Hosting:** `server/core.ts` is the whole app. `server/app.ts` runs it on Node, and `server/worker.ts` runs it on Cloudflare in one Durable Object that also holds the database.
- **`scripts/`:** installing releases, running them, backups and password resets.
- **`shared/`:** chord logic used by both. `music.ts` handles keys and conversion, `parse.ts` reads pasted text, `sheet.ts` holds the song format and edits.

## Songs and copyright

No songs are included. Most worship songs are copyrighted, so only add and share ones you have the right to use.

## Licence

[MIT](LICENSE)

The app’s own font, [Fraunces](https://github.com/undercasetype/Fraunces), is included under the SIL Open Font License 1.1.
