export const BUCKETS = ["0-5", "6-10", "11+"] as const;
export type Bucket = (typeof BUCKETS)[number];

export function bucketFor(runs: number): Bucket {
  if (runs <= 5) return "0-5";
  return runs <= 10 ? "6-10" : "11+";
}

/** 10 for the right bucket, 3 for the one next to it, otherwise 0. */
export function pointsFor(pick: Bucket, runs: number): number {
  const distance = Math.abs(BUCKETS.indexOf(pick) - BUCKETS.indexOf(bucketFor(runs)));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}
