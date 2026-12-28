/** A title boiled down for comparing, so that "10,000 Reasons (Bless the Lord)" and "10000 reasons" are the same song. */
export function plainTitle(title: string): string {
  const tidy = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/(\d),(?=\d{3})/g, '$1').replace(/['’‘`]/g, '')
    .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the (?=.)/, '');
  return tidy(title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')) || tidy(title) || title.trim().toLowerCase();
}
export const sameTitle = (a: string, b: string) => plainTitle(a) === plainTitle(b);
/** Two suggestions are for one song when the titles match and the artists, if both are given, do too. */
export const sameSuggestion = (a: { title: string; artist: string }, b: { title: string; artist: string }) =>
  sameTitle(a.title, b.title) && (!a.artist || !b.artist || sameTitle(a.artist, b.artist));
