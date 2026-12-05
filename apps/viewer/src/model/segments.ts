export interface TextRange {
  id: string;
  start: number;
  /** Exclusive. */
  end: number;
}

export interface Segment {
  start: number;
  end: number;
  text: string;
  /** Ranges covering this segment; empty for plain text. */
  ids: string[];
}

/**
 * Cuts a text at every range boundary, so that each piece is covered by a
 * fixed set of ranges. Ranges may overlap or nest; parts of a range outside
 * the text are ignored.
 */
export function segmentText(text: string, ranges: readonly TextRange[]): Segment[] {
  const clamp = (offset: number) => Math.min(Math.max(offset, 0), text.length);
  const clipped = ranges
    .map((range) => ({ id: range.id, start: clamp(range.start), end: clamp(range.end) }))
    .filter((range) => range.start < range.end);

  const cuts = new Set([0, text.length]);
  for (const range of clipped) cuts.add(range.start).add(range.end);
  const boundaries = [...cuts].sort((a, b) => a - b);

  const segments: Segment[] = [];
  for (let i = 0; i + 1 < boundaries.length; i += 1) {
    const start = boundaries[i]!;
    const end = boundaries[i + 1]!;
    segments.push({
      start,
      end,
      text: text.slice(start, end),
      ids: clipped.filter((range) => range.start <= start && end <= range.end).map((r) => r.id),
    });
  }
  return segments;
}
