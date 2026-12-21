import type { Attributes } from 'graphology-types'
import type { NodeDisplayData } from 'sigma/types'

/** What a style rule may change. A value left out or `undefined` keeps the default. */
export interface Style {
  color?: string
  /** A node's radius, or an edge's width, in pixels. Edges are drawn at least 0.5px wide. */
  size?: number
  /**
   * Draws an edge dashed, so that kinds of edge differ by more than color or width. `true` is a 6px dash and a 4px gap;
   * `[dash, gap]` sets both lengths in pixels, and a pattern with a length that is not above 0 draws solid. Dimming and hover keep it. Ignored on nodes.
   */
  dash?: boolean | [dash: number, gap: number]
  /** The name of the node template that draws a node, from the view's `nodeTemplates`. Unknown or left out, the `default` one. Ignored on edges. */
  template?: string
}

/** A dash style as lengths in pixels, or `undefined` for a solid line. */
export function dashLengths(dash: Style['dash']) {
  if (!dash) return undefined
  const [length, gap] = dash === true ? [6, 4] : dash
  // No dash, or no gap, is a solid line. The edge program would read a 0 as its default length instead.
  return length > 0 && gap > 0 ? { dash: length, gap } : undefined
}

/**
 * Given a node's or edge's attributes, `kind` included. Style from those alone: a view reruns a rule for an item only
 * when it redraws that item, so anything else the rule reads can go stale.
 */
export type StyleRule = (attributes: Attributes) => Style

// An `undefined` value would otherwise erase the default, e.g. `size: weight` on an edge without a weight.
function withoutUndefined(style: Style = {}): Style {
  return Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined))
}

export interface Theme {
  /** What a view's background is, so that anything filled to match it, such as a `box` node, does. Default white. */
  backgroundColor: string
  dimColor: string
  highlightColor: string
  selectionColor: string
}

// `selectionColor` and `highlightColor` need 3:1 contrast against a white background.
export const defaultTheme: Theme = {
  backgroundColor: '#ffffff',
  dimColor: '#e5e7eb',
  highlightColor: '#1d4ed8',
  selectionColor: '#c2410c',
}

/** Sigma's names, so a view can pass an item's state straight in. `isHighlighted` means selected. */
export interface ItemState {
  isHovered: boolean
  isHighlighted: boolean
  isDimmed: boolean
}

// Later layers win: style rule, dimmed, hovered, selected.
export function nodeLook(style: Style | undefined, state: ItemState, theme: Theme) {
  const { isHovered, isHighlighted, isDimmed } = state
  return {
    ...withoutUndefined(style),
    ...(isDimmed && { color: theme.dimColor, labelVisibility: 'hidden' as const }),
    ...(isHovered && { color: theme.highlightColor, labelVisibility: 'visible' as const }),
    // The label and its backing, so that selection is not color alone.
    ...(isHighlighted && {
      color: theme.selectionColor,
      labelVisibility: 'visible' as const,
      backdropVisibility: 'visible' as const,
      depth: 'topNodes' as const,
    }),
  }
}

/** Edges are never selected. */
export function edgeLook(style: Style | undefined, { isHovered, isDimmed }: ItemState, theme: Theme): Style {
  return {
    ...withoutUndefined(style),
    ...(isDimmed && { color: theme.dimColor }),
    ...(isHovered && { color: theme.highlightColor }),
  }
}

/** What a template reads: the node's color once hover, selection, and dimming are applied, and the theme's background. */
export interface NodeTemplateInput {
  color: string
  /** The theme's `backgroundColor`. */
  backgroundColor: string
  /** The node's `width` and `height` attributes in graph units, when both are positive numbers, as `layoutHierarchical` reads them. */
  width?: number
  height?: number
}

/**
 * How a node is drawn, as the Sigma display fields that place its label and back it. An app supplies these as the view's
 * `nodeTemplates`, and a style rule picks one by name. Drawn under hover, selection, and dimming.
 * A node drawn with `shape: 'rectangle'` that has a `width` and `height` is drawn that size in graph units, so that it
 * scales with zoom, and its label is cut to fit inside it, or hidden when the rectangle is too short for a line.
 */
export type NodeTemplate = (node: NodeTemplateInput) => Partial<NodeDisplayData>

/**
 * The built-in templates. `default`, which every node without a template gets, is Obsidian's: a dot with its label below.
 * `box` draws the label in a box edged in the node's color: a box of the node's `width` and `height` in graph units when
 * it has both, else one around the label, which grows with it, as Sigma has no wrapping.
 */
export type NodeTemplates = Record<string, NodeTemplate>

// How far in from a box's sides its label stops, in pixels.
const BOX_LABEL_PADDING = 6
// The room above and below a line of label that a box needs to show it, in pixels.
const BOX_LINE_ROOM = 2

export const nodeTemplates: NodeTemplates = {
  // Sigma backs a hovered node and its label with a shadowed box unless told not to.
  default: () => ({ labelPosition: 'below', backdropVisibility: 'hidden' }),
  box: ({ color, backgroundColor, width, height }) => ({
    labelPosition: 'over',
    labelVisibility: 'visible', // however small the node: its label is what is drawn
    opacity: 0, // the box is the node's backing, so the node itself does not show through the text
    backdropVisibility: 'visible',
    backdropColor: backgroundColor,
    backdropBorderColor: color,
    backdropBorderWidth: 1.5,
    backdropShadowBlur: 0,
    backdropCornerRadius: 4,
    ...(width && height
      ? { shape: 'rectangle', backdropArea: 'node' as const, backdropPadding: 0 }
      : { backdropArea: 'label' as const, backdropLabelPadding: BOX_LABEL_PADDING }),
  }),
}

/** The display fields of the template `name`, else of `default`. `templates` must have a `default`, as the view's do. */
export function templateLook(templates: NodeTemplates, name: string | undefined, node: NodeTemplateInput) {
  const template = name !== undefined && Object.hasOwn(templates, name) ? templates[name] : templates.default
  return template(node)
}

export type Rgba = [red: number, green: number, blue: number, alpha: number]

/** `from` to `to`, `amount` of the way, as a CSS color. Channels are 0 to 255, as Sigma's `colorToArray` gives them. */
export function mixRgba(from: Rgba, to: Rgba, amount: number) {
  const [r, g, b, a] = from.map((channel, i) => channel + (to[i] - channel) * amount)
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a / 255})`
}

/** How opaque the labels of nodes that are not hovered or selected are at a camera `ratio`, in tenths: 0 at 1 and up (the starting zoom), 1 at 0.4 and down. */
export function labelOpacity(ratio: number) {
  return Math.round(Math.min(1, Math.max(0, (1 - ratio) / 0.6)) * 10) / 10
}

/**
 * `label` as it fits in a box `room` pixels wide and tall, with `measure` giving the width of a text in pixels: whole,
 * else cut to end in an ellipsis, else `undefined` when the box has no room for a line of `labelSize` text or for a
 * character and the ellipsis.
 */
export function fitLabel(label: string, room: { width: number; height: number }, labelSize: number, measure: (text: string) => number) {
  const width = room.width - 2 * BOX_LABEL_PADDING
  if (room.height < labelSize + BOX_LINE_ROOM) return undefined
  if (measure(label) <= width) return label
  // ponytail: tries one length at a time; a binary search if labels run to hundreds of characters.
  for (let length = label.length - 1; length > 0; length--) {
    const cut = `${label.slice(0, length).trimEnd()}…`
    if (measure(cut) <= width) return cut
  }
  return undefined
}
