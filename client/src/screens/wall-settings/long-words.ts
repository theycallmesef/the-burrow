/** How many letters the longest word has; a line may break at a space or after a hyphen, so a word ends there. */
export function longestWord(text: string): number {
  return Math.max(0, ...(text.match(/[^\s-]+-?/g) ?? []).map((part) => part.length));
}
