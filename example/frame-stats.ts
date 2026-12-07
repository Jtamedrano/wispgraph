/** Median, 95th percentile (nearest rank), and longest of `times`, which must not be empty. */
export function frameStats(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b)
  const n = sorted.length
  return {
    frames: n,
    median: (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2,
    p95: sorted[Math.ceil(0.95 * n) - 1],
    max: sorted[n - 1],
  }
}
