export interface DedupeCandidate {
  category: string;
  color: string;
  description: string;
  tags: string[];
}

export interface DedupeMatch {
  matchedDescription: string;
  similarity: number;
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'with',
  'and',
  'of',
  'in',
  'on',
  'for',
  'style',
  'fit',
  'worn',
  'item',
  'clothing',
]);

function tokenize(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Checks whether a candidate garment likely duplicates an existing item in the
 * wardrobe or an earlier item in the same import batch.
 */
export function findDuplicateMatch(
  candidate: DedupeCandidate,
  existing: DedupeCandidate[],
  threshold: number = 0.55,
): DedupeMatch | null {
  const candCategory = candidate.category.trim().toLowerCase();
  const candColor = candidate.color.trim().toLowerCase();
  const candTokens = tokenize(`${candidate.color} ${candidate.description} ${candidate.tags.join(' ')}`);

  let best: DedupeMatch | null = null;

  for (const item of existing) {
    if (item.category.trim().toLowerCase() !== candCategory) continue;

    const itemColor = item.color.trim().toLowerCase();
    const colorMatches =
      itemColor === candColor || itemColor.includes(candColor) || candColor.includes(itemColor);
    if (!colorMatches) continue;

    const itemTokens = tokenize(`${item.color} ${item.description} ${item.tags.join(' ')}`);
    const similarity = jaccardSimilarity(candTokens, itemTokens);

    if (similarity >= threshold && (!best || similarity > best.similarity)) {
      best = { matchedDescription: item.description, similarity };
    }
  }

  return best;
}
