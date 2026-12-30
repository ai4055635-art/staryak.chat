export const RANKS = [
  { name: 'Bronze', from: 1 },
  { name: 'Silber', from: 5 },
  { name: 'Gold', from: 10 },
] as const;

export function rankFor(active: number) {
  const current = [...RANKS].reverse().find((rank) => active >= rank.from) ?? null;
  const next = RANKS.find((rank) => active < rank.from) ?? null;
  return { current, next, missing: next ? next.from - active : 0 };
}
