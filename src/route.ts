import type { EdgePath } from 'sigma/rendering'

/** How many straight legs a drawn route has, however many the route has: the shader reads this many. */
const LEGS = 8
const FLOAT = 0x1406 // WebGL2RenderingContext.FLOAT, which does not exist outside a browser
type Point = readonly [number, number]

const names = (axis: 'U' | 'V') => Array.from({ length: LEGS - 1 }, (_, i) => `route${axis}${i + 1}`)
const variableNames = [...names('U'), ...names('V')]

/**
 * A polyline edge path for Sigma. The route's points arrive as fractions of the source-to-target vector: along it
 * (`routeU`) and at right angles to it (`routeV`), which a zoom, a pan, and the camera's rotation all leave as they are.
 * Each of the `LEGS` legs takes an equal share of the edge, so that the vertices Sigma lays along it fall on the bends.
 */
export const routePath: EdgePath = {
  name: 'route',
  segments: LEGS * 8,
  uniforms: [],
  attributes: variableNames.map((name) => ({ name, size: 1, type: FLOAT })),
  variables: Object.fromEntries(variableNames.map((name) => [name, { type: 'number' as const, default: 0 }])),
  glsl: /*glsl*/ `
vec2 route_vertex(int i, vec2 source, vec2 target) {
  if (i <= 0) return source;
  if (i >= ${LEGS}) return target;
  float us[${LEGS - 1}] = float[${LEGS - 1}](${names('U').map((name) => `v_${name}`).join(', ')});
  float vs[${LEGS - 1}] = float[${LEGS - 1}](${names('V').map((name) => `v_${name}`).join(', ')});
  vec2 along = target - source;
  return source + us[i - 1] * along + vs[i - 1] * vec2(-along.y, along.x);
}

vec2 path_route_position(float t, vec2 source, vec2 target) {
  float x = clamp(t, 0.0, 1.0) * ${LEGS}.0;
  int leg = min(int(floor(x)), ${LEGS - 1});
  return mix(route_vertex(leg, source, target), route_vertex(leg + 1, source, target), x - float(leg));
}

float path_route_length(vec2 source, vec2 target) {
  float total = 0.0;
  for (int i = 0; i < ${LEGS}; i++) total += length(route_vertex(i + 1, source, target) - route_vertex(i, source, target));
  return total;
}
`,
}

/**
 * The path variables of an edge from `from` to `to` (graph coordinates) along `route`, or `undefined` if it is to be
 * drawn straight: a route that is not a list of points, one with more bends than a drawn route has, or an edge
 * whose two ends are in one place.
 */
export function routeVariables(route: unknown, from: Point, to: Point): Record<string, number> | undefined {
  if (!Array.isArray(route) || !route.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))) return undefined
  const along = [to[0] - from[0], to[1] - from[1]]
  const lengthSquared = along[0] ** 2 + along[1] ** 2
  if (!lengthSquared) return undefined
  // The edge itself runs from node center to node center, so the route's own ends add a leg each.
  const points = [from, ...(route as Point[]), to]
  // ponytail: past this a route draws straight, as it did before routes. Raise LEGS if real graphs get there.
  if (points.length > LEGS + 1) return undefined
  // Extra legs go where they change nothing: halving the longest.
  while (points.length < LEGS + 1) {
    let longest = 0
    for (let i = 1; i < points.length - 1; i++) {
      if (distance(points[i], points[i + 1]) > distance(points[longest], points[longest + 1])) longest = i
    }
    const [a, b] = [points[longest], points[longest + 1]]
    points.splice(longest + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
  }
  const variables: Record<string, number> = {}
  points.slice(1, -1).forEach(([x, y], i) => {
    const [dx, dy] = [x - from[0], y - from[1]]
    variables[`routeU${i + 1}`] = (dx * along[0] + dy * along[1]) / lengthSquared
    variables[`routeV${i + 1}`] = (dy * along[0] - dx * along[1]) / lengthSquared
  })
  return variables
}

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
