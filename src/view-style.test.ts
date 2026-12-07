import { expect, test } from 'vitest'
import { defaultTheme, edgeLook, nodeLook } from './view-style.js'

const theme = { dimColor: 'dim', highlightColor: 'hover', selectionColor: 'selected' }
const none = { isHovered: false, isHighlighted: false, isDimmed: false }
const rule = { color: 'rule', size: 7 }

test('with no state, the style rule is drawn', () => {
  expect(nodeLook(rule, none, theme)).toEqual(rule)
  expect(edgeLook(rule, none, theme)).toEqual(rule)
})

test('hover highlights over the rule and keeps its size', () => {
  // The label goes up a layer with the node, or the backing would cover it.
  expect(nodeLook(rule, { ...none, isHovered: true }, theme)).toMatchObject({
    color: 'hover',
    size: 7,
    labelDepth: 'topNodes',
  })
  expect(edgeLook(rule, { ...none, isHovered: true }, theme)).toEqual({ color: 'hover', size: 7 })
})

test('a selected node is not shown by color alone', () => {
  expect(nodeLook(rule, { ...none, isHighlighted: true }, theme)).toEqual({
    color: 'selected',
    size: 7,
    labelVisibility: 'visible',
    backdropVisibility: 'visible',
    depth: 'topNodes',
    labelDepth: 'topNodes',
  })
})

test('dimming fades toward the background and drops the label', () => {
  expect(nodeLook(rule, { ...none, isDimmed: true }, theme)).toEqual({ color: 'dim', size: 7, labelVisibility: 'hidden' })
  expect(edgeLook(rule, { ...none, isDimmed: true }, theme)).toEqual({ color: 'dim', size: 7 })
})

test('selection wins over hover, and both win over dimming', () => {
  const all = { isHovered: true, isHighlighted: true, isDimmed: true }
  expect(nodeLook(rule, all, theme)).toMatchObject({ color: 'selected', labelVisibility: 'visible' })
  expect(nodeLook(rule, { ...all, isHighlighted: false }, theme)).toMatchObject({
    color: 'hover',
    labelVisibility: 'visible',
  })
})

// WCAG 2 contrast ratio of two `#rrggbb` colors.
const contrast = (one: string, other: string) => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const channel = parseInt(hex.slice(at, at + 2), 16) / 255
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a)
  return (light + 0.05) / (dark + 0.05)
}

// Dimmed items are exempt: they are meant to fade into the background.
test('the default selection and highlight colors have 3:1 contrast on the default, white, background', () => {
  expect(contrast('#000000', '#ffffff')).toBeCloseTo(21)
  for (const color of [defaultTheme.selectionColor, defaultTheme.highlightColor]) {
    expect(contrast(color, '#ffffff')).toBeGreaterThanOrEqual(3)
  }
})
