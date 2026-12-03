const words = [
  "stack", "queue", "pointer", "array", "memory", "value", "loop", "branch", "object", "method",
  "string", "number", "graph", "vertex", "edge", "search", "order", "cost", "space", "time",
  "input", "output", "state", "record", "field", "table", "index", "block", "cache", "thread",
];

export function plainLines(count: number, seed: number): string[] {
  let state = seed * 7919 + 17;
  const next = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state;
  };
  return Array.from({ length: count }, () => Array.from({ length: 11 }, () => words[(next() >>> 16) % words.length]).join(" "));
}

export function plainTextOfAbout(chars: number, seed: number): string[] {
  return plainLines(Math.ceil(chars / 70), seed);
}

export function aboutSevenThousandChars(seed: number): string[] {
  return plainTextOfAbout(7000, seed);
}

export function sentencesOfAbout(chars: number, seed: number): string[] {
  return plainTextOfAbout(chars, seed).map((line, i) => (i % 5 === 4 ? `${line}.` : line));
}
