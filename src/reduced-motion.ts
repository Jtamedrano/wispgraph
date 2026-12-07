/** Asked at the time of each move, so a change of the setting is followed at once. `false` outside a window. */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}
