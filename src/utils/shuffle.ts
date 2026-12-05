/**
 * Unbiased Fisher-Yates shuffle. When `anchorFirst` is provided and present
 * (by reference or custom equality), it remains at index 0 while the rest are shuffled.
 */
export function fisherYatesShuffle<T>(
  items: readonly T[],
  anchorPredicate?: (item: T) => boolean,
): T[] {
  if (items.length <= 1) return [...items];

  const pool = [...items];
  let anchor: T | undefined;
  if (anchorPredicate) {
    const idx = pool.findIndex(anchorPredicate);
    if (idx !== -1) {
      [anchor] = pool.splice(idx, 1);
    }
  }

  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  return anchor !== undefined ? [anchor, ...pool] : pool;
}
