import { expect, test } from 'vitest'
import { routeVariables } from './route.js'

type Point = [number, number]

// The points the shader rebuilds from the variables, between the two ends.
function rebuilt(variables: Record<string, number>, from: Point, to: Point): Point[] {
  const along = [to[0] - from[0], to[1] - from[1]]
  return Array.from({ length: 7 }, (_, i) => {
    const [u, v] = [variables[`routeU${i + 1}`], variables[`routeV${i + 1}`]]
    return [from[0] + u * along[0] - v * along[1], from[1] + u * along[1] + v * along[0]] as Point
  })
}

const onSegment = ([x, y]: Point, [x1, y1]: Point, [x2, y2]: Point) =>
  Math.abs((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)) < 1e-9 && x >= Math.min(x1, x2) - 1e-9 && x <= Math.max(x1, x2) + 1e-9 && y >= Math.min(y1, y2) - 1e-9 && y <= Math.max(y1, y2) + 1e-9

test('the variables rebuild the route, padded with points on it, between the nodes', () => {
  const [from, to]: Point[] = [[2, 3], [12, -5]] // slanted, so that a mix of u and v with the axes would show
  const route: Point[] = [[2, 3], [2, 1], [12, 1], [12, -5]]
  const points = rebuilt(routeVariables(route, from, to)!, from, to)
  const polyline = [from, ...route, to]

  expect(points).toHaveLength(7)
  // Every point of the route is there, in order, and every other point lies on it.
  const found = route.map((p) => points.findIndex(([x, y]) => Math.hypot(x - p[0], y - p[1]) < 1e-9))
  expect(found.every((i) => i >= 0)).toBe(true)
  expect(found).toEqual([...found].sort((a, b) => a - b))
  for (const point of points) expect(polyline.slice(1).some((end, i) => onSegment(point, polyline[i], end))).toBe(true)
})

test('a route that is not a list of points, or whose ends are in one place, draws straight', () => {
  expect(routeVariables(undefined, [0, 0], [1, 1])).toBeUndefined()
  expect(routeVariables('a', [0, 0], [1, 1])).toBeUndefined()
  expect(routeVariables([[0, 0], [NaN, 1]], [0, 0], [1, 1])).toBeUndefined()
  expect(routeVariables([[0, 0], ['1', 1]], [0, 0], [1, 1])).toBeUndefined()
  expect(routeVariables([[0, 0], [1, 1]], [5, 5], [5, 5])).toBeUndefined()
})

test('a route with more points than fit draws straight, and the most that fit does not', () => {
  const route = (length: number) => Array.from({ length }, (_, i) => [i, i % 2])
  expect(routeVariables(route(7), [0, 0], [10, 0])).toBeDefined()
  expect(routeVariables(route(8), [0, 0], [10, 0])).toBeUndefined()
})
