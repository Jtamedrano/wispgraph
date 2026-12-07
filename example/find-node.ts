import type { AbstractGraph, Attributes } from 'graphology-types'
import { matchNodes } from 'wispgraph'

export const nodeName = (attributes: Attributes, id: string): string => String(attributes.label || id)

/** The node named `text`, else the first whose name contains it, ignoring case. A node's name is its label, or its id. */
export function findNode(graph: AbstractGraph, text: string): string | undefined {
  const wanted = text.trim().toLowerCase()
  if (!wanted) return
  const named = (matches: (name: string) => boolean) =>
    matchNodes(graph, (attributes, id) => matches(nodeName(attributes, id).toLowerCase()))[0]
  return named((name) => name === wanted) ?? named((name) => name.includes(wanted))
}
