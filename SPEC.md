# Worship Night Chord Sheet App: Functional Spec

## How to use this document

This spec describes what the app does, not how to build it. Framework, data storage, sign-in method, live-update mechanism, hosting and visual design are the builder's decisions. Make them, and record the significant ones in the project README.

- Build **Iteration 1** completely before starting **Iteration 2**.
- Items marked **(assumed)** were filled in by the spec author rather than requested. Build them as written unless the project owner says otherwise.

## 1. Purpose

People leading worship in homes and small gatherings need everyone on the same song, in the same key, without printing sheets or passing a phone around. A leader keeps a library of songs, builds a setlist, and opens a room by showing a QR code. Musicians who scan it see chords and lyrics; singers see only lyrics. The night can change direction, so musicians can add songs on the spot.

### What success looks like

- A pasted chord sheet is usable within a minute, usually with no corrections.
- Someone who has never seen the app scans the code and is reading lyrics within about 15 seconds.
- A requested song goes from "let's do this one" to everyone's screen in a few taps.

### Out of scope

Audio playback, metronome, recording, chat, video, projector slide design, public song sharing or social features, and native mobile apps.

## 2. People and roles

| Role | Account needed | What they do |
|---|---|---|
| **Host** | Yes | Owns a library and setlists, opens a room and leads it |
| **Musician** | No (assumed) | Sees chords and lyrics, adds songs to the room. Signing in also makes their own library available there |
| **Singer** | No (assumed) | Sees lyrics only and follows along |

One person can host one night and join as a musician or singer on another. Any account holder has a library.

## 3. Core concepts

- **Song:** title, optional artist, optional key, optional tempo and notes, and a chord sheet made of labelled sections.
- **Library:** all songs belonging to one account.
- **Setlist:** an ordered list of songs, each with the key to play it in.
- **Room:** a live session with a queue of songs, a current song and participants.

---

# Iteration 1

## 4. Song library

- Add, view, edit, duplicate and delete songs. Deleting asks for confirmation and warns if the song is in a setlist.
- Search by title, artist or lyrics, and sort by title or recently added.
- Editing covers song details, lyrics, chords, section labels and section order.
- An empty library points the user straight to pasting a first song.

### Tutorial

- Someone with an empty library is guided through adding a song, making a setlist and hosting a room, using the real app. What they make is kept.
- Each step moves on when it is done. Next is always available, the tutorial can be skipped, and progress survives a reload.
- It starts by itself once per account on each device, and only if the account has no songs or setlists. **Replay tutorial** in the Menu starts it again.
- Guests in a room never see it.

### Working offline and syncing

- Once someone has signed in on a device, their library works there without a connection. They can open the app, paste a new song, and view, search, transpose, edit and delete songs.
- Setlists work offline in the same way (assumed).
- Songs added offline are saved on the device straight away. When a connection returns, anything not yet in the user's account is uploaded and stored online automatically.
- Signing in on any device gives access to every song stored online in that account. Changes made on one device reach the others when they next connect.
- Syncing never creates duplicates, even if the connection drops partway through, and a deleted song does not come back (assumed).
- If the same song was changed on two devices before they synced, both versions are kept and the user is told. Nothing is silently overwritten (assumed).
- The app shows when it is offline and which songs have not been uploaded yet (assumed).
- Signing out removes the songs from that device. If some have not been uploaded, the user is warned first (assumed).
- Creating an account, signing in for the first time on a device, and hosting or joining a room still need a connection.

## 5. Pasting a chord sheet

The user pastes text, sees a preview of the interpreted result, fixes anything wrong, and saves.

### Formats to recognise

1. **Chords above lyrics**, the most common layout on chord websites.
2. **Chords inline with lyrics**, such as `[G]Amazing [G7]grace`.
3. **Letter chords**, including sharps, flats, minors, sevenths, suspended, added, diminished, augmented and slash chords (`F#m7`, `Bbsus4`, `D/F#`).
4. **Nashville numbers**, including accidentals, qualities and slash chords (`1`, `6m`, `6-`, `b7`, `4maj7`, `5/7`).
5. **Section headings**, such as `[Verse 1]`, `Chorus:` or `BRIDGE`.
6. **Chord-only lines**, such as intros and turnarounds, including bar lines and repeat marks.

### Importing files

- **Import file(s)** sits beside pasting and accepts one or more files: plain text, ChordPro (including SongSelect's), Word (.docx), rich text and PDF.
- One song opens for checking, as a pasted song does. Several are listed so each can be checked, renamed or left out before saving together.
- Chords stay over the right words even where the document's letters differ in width.
- Songs already in the library are pointed out and left unticked. A file that can't be read is named with the reason, and does not stop the others.
- Copyright lines and CCLI numbers are kept and shown beneath the song, including to singers.
- Files are read on the device. Scans, photos and older Word files (.doc) are not supported.

### Behaviour

- Detect automatically whether the sheet uses letters or numbers, and let the user override this.
- For letter sheets, use a stated key if there is one; otherwise suggest a key from the chords. The user confirms or changes it.
- For number sheets, no key is needed to save. The user is asked for one the first time they want letter chords.
- Distinguish chord lines from lyric lines carefully. A lyric line beginning with "A" or "Am" is not a chord line, and `[A]` is a chord while `[Verse]` is a heading.
- Handle messy input: tabs, irregular spacing, blank lines and Windows or Mac line endings.
- Keep anything not understood as visible text and flag it in the preview. Never silently drop content.
- Keep the original pasted text so the user can view it or start over from it.
- Accept lyrics with no chords as a valid song.

## 6. Chord placement

- Each chord belongs to a specific point in the lyrics, not to a column on the screen. It stays over the same syllable when text size, screen width, key or notation changes.
- When a long line wraps, each chord wraps with its lyric.
- On paste, chord position comes from the spacing in the source. If a chord lands just off the start of a word, the app may snap it to the likely word or syllable.
- Chords may sit before the first word, after the last word, or on a line with no lyrics.
- Chords close together must not overlap or become unreadable.

### Adjusting by hand

- Move a chord by dragging it, and by small steps left or right without dragging.
- Add, change or delete a chord at any point in a line.
- Reclassify a line as chords, lyrics or a section heading.
- Undo and redo during an editing session.
- All of this works on a phone touchscreen as well as with a mouse and keyboard.

## 7. Keys and notation

Any song can be shown in any key, or in Nashville numbers, whichever form it was entered in.

- Choose a target key directly, or step up or down by a semitone.
- Switch between letters and numbers at any time.
- Transposing changes the root and bass note and preserves the rest of the chord (`D/F#` up two semitones is `E/G#`).
- Spell chords to suit the target key: Bb rather than A# in F major, F# rather than Gb in D major.
- Chords outside the key work in both directions (F in the key of G is `b7`).
- Repeated transposition never degrades a song. Returning to the starting key gives the starting chords.
- Changing the displayed key does not alter the saved song unless the user chooses to save it as the default.
- **Minor keys (assumed):** number relative to the relative major, so the home chord of a song in E minor is `6m`.
- **Capo (assumed):** a musician can set a capo fret and see the shapes to play, alongside the actual sounding key.

### Worked example

These are the same song with the same chord positions.

Pasted, key of G:

```text
[Verse 1]
G       G7         C         G
Amazing grace, how sweet the sound
```

Shown in A:

```text
A       A7         D         A
Amazing grace, how sweet the sound
```

Shown in Nashville numbers (a seventh on the 1 chord should be typeset so it cannot be read as "seventeen", for example with a raised 7):

```text
1       1⁷         4         1
Amazing grace, how sweet the sound
```

## 8. Setlists

- Create, rename, duplicate and delete setlists.
- Add songs from the library, reorder them and remove them.
- Set a key for each song within the setlist without changing the library song.
- The same song may appear more than once.
- Edits to a library song appear in the setlists that use it.
- Start a room directly from a setlist.

## 9. Rooms

### Opening and joining

- A host opens a room from a setlist, or empty.
- The app shows a large QR code, plus a link and a short code for anyone who cannot scan. The host can bring these up again at any time.
- Scanning opens the room in the phone's browser with nothing to install.
- The person enters a display name and picks **Musician** or **Singer**. They can switch role later.
- Late arrivals land on the current song.
- An invalid code or ended room gives a clear message.

### Connecting from any network

- Anyone with the QR code, link or room code can connect to the host's room over any internet connection, including mobile data. They do not need to be on the host's Wi-Fi.
- One QR code and link work for everyone, whichever network they are on. Nobody has to choose a connection type, change network settings or install anything.
- The host does not have to change router or firewall settings each time they open a room.
- Everything in a room works the same on any network: following along, adding songs, changing keys and reconnecting.
- Switching networks during a room, such as from Wi-Fi to mobile data, is treated as a brief lost connection. The person rejoins automatically, in the same role.
- Connections from outside the host's network are encrypted (assumed).
- Being reachable from the internet must not expose anything new. Only people with the code can see a room, libraries stay private as described in this spec, and repeated guessing of room codes or passwords is limited (assumed).
- If the app can currently be reached only on the host's own network, the host is told so when showing the QR code (assumed).

### What each role sees

- **Musicians** see chords, lyrics, section labels, the key and the upcoming queue. Each can choose letters or numbers, capo and text size for their own screen without affecting others.
- **Singers** see lyrics, section labels and the upcoming song titles. No chords appear and no gaps are left where chords were. Chord-only sections show just their label, such as "Instrumental".

### Following along (assumed)

- The host chooses the current song, and everyone's screen moves to it.
- Anyone can browse to another song in the queue. While they are away from the current song, a clear "Return to current song" control is shown and their screen is not pulled away.
- Scrolling within a song is individual.
- Phone screens stay awake during a room where the device allows it.

### Adding songs live

- The host and all musicians can add songs to the queue. Singers cannot, but they can suggest songs.
- **Suggestions:** a singer names a song, and an artist if they like. Everyone in the room can see what has been suggested, and other singers can add their name to a suggestion. The same song suggested twice counts as one, even if it is typed slightly differently.
- When a musician adds a song, suggestions come first, highlighted, with who asked for them. Those wanted by the most people are at the top and stand out more. If a suggested song is in an available library it can be added from there; otherwise a signed-in musician can paste it.
- Adding a suggested song clears the suggestion and tells the singers who asked. The host or a co-leader can dismiss a suggestion.
- They can choose from the combined libraries of the host and every signed-in musician in the room, regardless of whose song it is.
- The picker is searchable across all of those libraries and shows whose library each song is from.
- When adding, choose the key and either "play next" or "add to end".
- New songs appear on everyone's queue without a refresh.
- A musician with no account can still add songs from other people's libraries.
- A signed-in musician can paste a new song during the room; it is saved to their library and can then be added.

### Sharing and ownership

- On joining, signed-in musicians are told that their library will be available to the host and musicians in this room.
- Access lasts only while the room is open and that person is in it. Others can view and queue songs, but never edit or delete them.
- A queued song is a copy for that room. It stays available if its owner leaves, and later library edits do not change it mid-song.
- A signed-in participant can save a queued song to their own library as a separate copy (assumed).

### Control of the room (assumed)

| Action | Host | Musician | Singer |
|---|---|---|---|
| Change own display settings | Yes | Yes | Yes |
| Browse the queue | Yes | Yes | Yes |
| Add a song | Yes | Yes | No |
| Suggest a song | No need | No need | Yes |
| Dismiss a suggestion | Yes | No | No |
| Remove a song | Any | Only ones they added | No |
| Change the current song, queue order or shared key | Yes | No | No |
| Remove a participant or end the room | Yes | No | No |

- The host can make any musician a co-leader, who may then change the current song, queue order and shared key.
- Changing the shared key updates every musician's screen and briefly announces the new key.

### Connection problems and ending

- If someone loses connection, the song on their screen stays readable and a small notice appears. They rejoin automatically, in the same role, at the current song.
- If the host disconnects, the room stays open and the host can return and resume control.
- A room ends when the host ends it, or after 12 hours without activity. Its code then stops working.
- After ending, the host can save the final queue as a setlist. Songs from other people's libraries are copied into the host's library when they do.

## 10. Experience requirements

- **Phone first** for rooms and reading. Library editing must also be comfortable on a tablet or laptop.
- Readable at arm's length in a dim room: strong contrast, adjustable text size, a choice of fonts for songs (including sans serif, serif and monospace), a choice of colour palettes and a dark display option.
- Chords are visually distinct from lyrics by more than colour alone.
- Reading a song has minimal clutter, with controls out of the way but easy to reach.
- Queue and current-song changes reach other devices within about two seconds on a normal connection.
- A room works smoothly with at least 50 participants.
- Core actions work with a keyboard and a screen reader.
- Libraries are private outside the rooms their owners join.

### Updates

- Each release of the service is marked with a git tag, such as `v1.2.0`. The running service can be updated to a chosen tag.
- Updating leaves accounts, songs, setlists and other user information unchanged, unless a feature in that release deliberately changes them. The release notes must say so when it does.
- Data is backed up before every update. If an update fails, the previous version and its data can be restored (assumed).
- People stay signed in, and songs waiting to upload from a device still sync after an update (assumed).
- The app shows which version is running (assumed).

## 11. Iteration 1 acceptance checks

1. Paste the worked example. It saves with the chords over the same words, and displays correctly in A and in numbers.
2. Paste a number-only sheet, choose the key of E, and see correct letter chords.
3. Paste the same song in chords-above and inline formats. Both give the same result.
4. Move a chord on a phone, save, reopen, then change key and text size. It stays over the chosen syllable.
5. Transpose a song through all twelve keys and back. The chords match the original.
6. Set a different key in a setlist. The library song's key is unchanged.
7. Open a room and join from two other devices, one musician and one singer. The musician sees chords; the singer sees none.
8. As a guest musician, add a song from a second musician's library. It appears for everyone without a refresh.
9. Have that second musician leave. The queued song is still readable, but the rest of their library is no longer offered.
10. Turn off a participant's connection during a song. The song stays visible, and the device catches up on reconnecting.
11. End the room and try the QR code again. It explains that the room has ended.
12. With the host on Wi-Fi, scan the QR code from a phone using only mobile data. It joins, follows song changes within about two seconds, and rejoins by itself after switching to Wi-Fi.
13. Turn off a device's connection, close and reopen the app, and paste a new song. It is saved and readable. Reconnect, and it uploads once without being asked.
14. Sign in on a second device. All songs stored online are there, including the one from check 13.
15. Edit the same song on two offline devices, then reconnect both. Neither edit is lost.
16. Update the service from one tag to the next. Every account, song and setlist is unchanged, and a song still waiting to upload from an offline device syncs afterwards.

---

# Iteration 2

## 12. Online song search

> **Dropped by the project owner, December 2026.** The only suitable source found that permits this was WorshipCommons, which lacks most current worship songs. Do not build this unless the owner asks for it again.

- From the library, or while adding a song in a room, a signed-in user searches online sources by title or artist.
- Results show title, artist, source and, where available, key and rating.
- Selecting a result opens the same preview as pasting, so it can be checked and corrected before saving.
- Imported songs keep a link to their source.
- If a source is unavailable or returns nothing, say so and offer pasting instead. Search problems must never affect the rest of the app.

**Source constraint:** the owner named Ultimate Guitar as an example. Before building, check whether each candidate source offers an official API, licence or other permitted access, and use only sources that do. Do not bypass logins, paywalls or blocking. If Ultimate Guitar does not permit it, offer a shortcut that opens its search results in a new tab so the user can copy and paste the sheet themselves.

### Acceptance checks

1. Search for a song, preview a result, save it, and transpose it like any other song.
2. With a source unavailable, the user sees a clear message and can still paste a song.

---

## 13. For the owner to settle before a public launch

These do not block building or private testing.

- **Song licensing:** storing and showing copyrighted lyrics and chords to a group may need a licence, such as those offered by CCLI. Confirm what applies to the intended use.
- **App name:** not yet chosen.
