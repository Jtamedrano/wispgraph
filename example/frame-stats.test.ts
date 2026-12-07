import { expect, test } from 'vitest'
import { frameStats } from './frame-stats.js'

test('median and 95th percentile of frame times, in any order', () => {
  const oneToTwenty = [20, 3, 1, 19, 2, 4, 18, 5, 6, 17, 7, 8, 16, 9, 10, 15, 11, 12, 14, 13]
  expect(frameStats(oneToTwenty)).toEqual({ frames: 20, median: 10.5, p95: 19, max: 20 })
  expect(frameStats([30, 10, 20])).toEqual({ frames: 3, median: 20, p95: 30, max: 30 })
})
