/** What the tutorial says, worked out from where the person is. Kept apart from the screen so it can be tested. */
export type Stage = 'song' | 'setlist' | 'room' | 'lead';
export type Place = {
  path: string;
  /** This person is hosting the room on screen. */
  hosting: boolean;
  /** The server can't be reached, or no longer knows who this is. */
  offline: boolean;
};
export type Card = { step: 1 | 2 | 3; title: string; text: string; /** The `data-tour` name of what to highlight. */ target?: string; last?: boolean };

export const EXAMPLE_SONG = `Title: Amazing Grace
Artist: John Newton

[Verse 1]
G       G7         C         G
Amazing grace, how sweet the sound
G                        D
That saved a wretch like me
G      G7           C      G
I once was lost, but now am found
G         D        G
Was blind, but now I see`;

const isSetlist = (path: string) => /^\/setlists\/./.test(path);

/** Null when there is nothing to say here. */
export function cardFor(stage: Stage, { path, hosting, offline }: Place): Card | null {
  if (hosting) {
    if (stage === 'room') return { step: 3, title: 'Invite people', target: 'invite',
      text: 'Your room is open. Tap Invite to show a QR code that anyone can scan. They don’t need an account.' };
    if (stage === 'lead') return { step: 3, title: 'Lead the room', target: 'lead', last: true,
      text: 'Prev and Next change the song on everyone’s screen. When you’re done, tap 👥 and then End room.' };
    return null;
  }
  if (stage === 'song') {
    const card = { step: 1, title: 'Add a song' } as const;
    if (path === '/songs/new') return { ...card, target: 'new-song', text: 'Paste a chord sheet, or tap Use an example. Then tap Check it, look it over and save it.' };
    if (path === '/') return { ...card, target: 'add-song', text: 'Songs live in your library. Tap the highlighted button to add one.' };
    return { ...card, target: 'songs', text: 'Songs live in your library. Tap Songs to go there.' };
  }
  if (stage === 'setlist') {
    const card = { step: 2, title: 'Make a setlist' } as const;
    if (isSetlist(path)) return { ...card, target: 'add-to-setlist', text: 'Tap Add songs, choose your song, then tap Close.' };
    if (path === '/setlists') return { ...card, target: 'new-setlist', text: 'Give your setlist a name, such as Friday night, then tap Create.' };
    return { ...card, target: 'setlists', text: 'A setlist holds the songs for a night, in order. Tap Setlists to make one.' };
  }
  if (stage === 'room') {
    const card = { step: 3, title: 'Host a room', last: true } as const;
    if (offline) return { ...card, text: 'Hosting needs a connection, and you need to be signed in. You can finish now and replay this from the Menu later.' };
    if (isSetlist(path)) return { ...card, target: 'open-room', text: 'A room shows the same song on everyone’s screen. Tap Open a room to start one with this setlist.' };
    if (path === '/setlists') return { ...card, target: 'setlist-list', text: 'Open a setlist to host a room with its songs.' };
    return { ...card, target: 'setlists', text: 'You host a room from a setlist. Tap Setlists, then open one.' };
  }
  return null;
}
