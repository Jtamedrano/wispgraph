import { expect, test } from 'vitest'
import { dashLengths, defaultTheme, edgeLook, fitLabel, nodeLook, labelOpacity, mixRgba, nodeTemplates, templateLook } from './view-style.js'

const theme = { backgroundColor: 'background', dimColor: 'dim', highlightColor: 'hover', selectionColor: 'selected' }
const none = { isHovered: false, isHighlighted: false, isDimmed: false }
const rule = { color: 'rule', size: 7 }

test('with no state, the style rule is drawn', () => {
  expect(nodeLook(rule, none, theme)).toEqual(rule)
  expect(edgeLook(rule, none, theme)).toEqual(rule)
})

test('hover highlights over the rule and keeps its size', () => {
  expect(nodeLook(rule, { ...none, isHovered: true }, theme)).toMatchObject({ color: 'hover', size: 7, labelVisibility: 'visible' })
  expect(edgeLook(rule, { ...none, isHovered: true }, theme)).toEqual({ color: 'hover', size: 7 })
})

test('a selected node is not shown by color alone', () => {
  expect(nodeLook(rule, { ...none, isHighlighted: true }, theme)).toEqual({
    color: 'selected',
    size: 7,
    labelVisibility: 'visible',
    backdropVisibility: 'visible',
    depth: 'topNodes',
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

test('an edge keeps its dash when hovered or dimmed', () => {
  const dashed = { color: 'rule', dash: true }
  expect(edgeLook(dashed, { ...none, isHovered: true }, theme)).toEqual({ color: 'hover', dash: true })
  expect(edgeLook(dashed, { ...none, isDimmed: true }, theme)).toEqual({ color: 'dim', dash: true })
})

test('dash is true for the default pattern, or a dash and gap length in pixels', () => {
  expect(dashLengths(true)).toEqual({ dash: 6, gap: 4 })
  expect(dashLengths([2, 8])).toEqual({ dash: 2, gap: 8 })
})

test('an edge with no dash, or false, is solid', () => {
  expect(dashLengths(undefined)).toBeUndefined()
  expect(dashLengths(false)).toBeUndefined()
})

// The shader reads a length of 0 as "use the default", so a pattern with no dash or no gap would draw wrongly.
test('a pattern with no dash or no gap is solid', () => {
  for (const pattern of [[0, 4], [6, 0], [-1, 4], [6, NaN]] as [number, number][]) {
    expect(dashLengths(pattern)).toBeUndefined()
  }
})

test('a node with no template is drawn the Obsidian way: a dot with its label below', () => {
  expect(templateLook(nodeTemplates, undefined, { color: '#123456', backgroundColor: '#fff' })).toMatchObject({ labelPosition: 'below' })
})

test('a node with an unknown template is drawn the default way', () => {
  expect(templateLook(nodeTemplates, 'nope', { color: '#123456', backgroundColor: '#fff' })).toEqual(templateLook(nodeTemplates, undefined, { color: '#123456', backgroundColor: '#fff' }))
})

test('the box template draws the label inside a box edged in the node color', () => {
  expect(templateLook(nodeTemplates, 'box', { color: '#123456', backgroundColor: '#fff' })).toMatchObject({
    labelPosition: 'over',
    backdropVisibility: 'visible',
    backdropArea: 'label',
    backdropBorderColor: '#123456',
  })
})

test('the box template is filled in the theme background', () => {
  expect(templateLook(nodeTemplates, 'box', { color: 'c', backgroundColor: '#111111' })).toMatchObject({ backdropColor: '#111111' })
})

test('an app can add a template, and replace the default one', () => {
  const templates = { ...nodeTemplates, wide: () => ({ labelSize: 20 }), default: () => ({ labelPosition: 'right' as const }) }
  expect(templateLook(templates, 'wide', { color: 'c', backgroundColor: 'b' })).toEqual({ labelSize: 20 })
  expect(templateLook(templates, undefined, { color: 'c', backgroundColor: 'b' })).toEqual({ labelPosition: 'right' })
})

test('mixRgba blends two colors, and returns each end exactly', () => {
  const black: [number, number, number, number] = [0, 0, 0, 255]
  const white: [number, number, number, number] = [255, 255, 255, 255]
  expect(mixRgba(black, white, 0.5)).toBe('rgba(128, 128, 128, 1)')
  expect(mixRgba(black, white, 0)).toBe('rgba(0, 0, 0, 1)')
  expect(mixRgba(black, white, 1)).toBe('rgba(255, 255, 255, 1)')
})

test('hovering a node does not back it with a box, unless its template does', () => {
  expect(nodeLook(rule, { ...none, isHovered: true }, theme)).not.toHaveProperty('backdropVisibility')
  expect(templateLook(nodeTemplates, undefined, { color: 'c', backgroundColor: 'b' })).toMatchObject({ backdropVisibility: 'hidden' })
})

test('labels fade in as the camera zooms in: none at the starting zoom, all at 0.4 and below, in tenths', () => {
  expect(labelOpacity(2)).toBe(0)
  expect(labelOpacity(1)).toBe(0)
  expect(labelOpacity(0.7)).toBe(0.5)
  expect(labelOpacity(0.4)).toBe(1)
  expect(labelOpacity(0.1)).toBe(1)
  expect(labelOpacity(0.69)).toBe(0.5) // a step of a tenth, so that the view redraws ten times at most
})

// Each character 10px wide, so the sums are easy to check.
const tenEach = (text: string) => text.length * 10

test('a label that fits in its box is kept whole', () => {
  // 6px of padding each side leaves 88px: room for 8 characters.
  expect(fitLabel('Roadmap', { width: 100, height: 40 }, 12, tenEach)).toBe('Roadmap')
})

test('a label too long for its box is cut, with an ellipsis, to fit', () => {
  expect(fitLabel('A long node label', { width: 100, height: 40 }, 12, tenEach)).toBe('A long…')
})

test('a label is hidden in a box too short for a line of it, or too narrow for a character and an ellipsis', () => {
  expect(fitLabel('Roadmap', { width: 100, height: 13 }, 12, tenEach)).toBeUndefined()
  expect(fitLabel('Roadmap', { width: 25, height: 40 }, 12, tenEach)).toBeUndefined()
})

test('the box template draws a node with a width and height as a rectangle, with the box around it', () => {
  expect(templateLook(nodeTemplates, 'box', { color: 'c', backgroundColor: 'b', width: 220, height: 72 })).toMatchObject({
    shape: 'rectangle',
    backdropArea: 'node',
  })
  expect(templateLook(nodeTemplates, 'box', { color: 'c', backgroundColor: 'b' })).toMatchObject({ backdropArea: 'label' })
})
