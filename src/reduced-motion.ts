/** Asked on each camera move and as each organic layout starts. `false` outside a window. */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}
