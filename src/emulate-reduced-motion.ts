// For browser tests only.
/// <reference types="@vitest/browser-playwright" />
import { cdp } from 'vitest/browser'

export const emulateReducedMotion = (on: boolean) =>
  cdp().send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }],
  })
