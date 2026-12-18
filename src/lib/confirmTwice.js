// Every delete asks twice (Sir, 18 Dec 2026): the first question says what goes, the second is the last chance.
export function confirmTwice(message) {
  if (typeof confirm !== "function") return false;
  if (!confirm(message)) return false;
  return confirm("Please confirm once more. This cannot be undone.\n\n" + String(message).split("\n")[0]);
}
