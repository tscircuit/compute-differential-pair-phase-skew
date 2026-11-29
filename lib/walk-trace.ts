import type { LayerRef, PcbTraceRoutePoint, Point } from "circuit-json"
import {
  getLayerChangeLength,
  type LayerChangeBoard,
} from "./get-layer-change-length"

/**
 * A straight copper piece in PCB world XY (mm, +X right, +Y up, +Z above)
 * and its starting distance along the trace.
 */
export type TraceStep = {
  start: Point
  end: Point
  layer: LayerRef
  width: number
  /** Distance along the walk from its first point to `start`, in mm. */
  startDistance: number
  length: number
  /** Z-distance of any layer changes (vias or through pads) directly before `start`, in mm. */
  layerChangeLengthBeforeMm: number
  /** Z-distance of any layer changes directly after `end`, in mm. */
  layerChangeLengthAfterMm: number
}

/** A trace's steps in walk order, and its total length including vias, in mm. */
export type TraceWalk = {
  steps: TraceStep[]
  length: number
}

/**
 * A point the route passes through and the layers copper joins there: one
 * for a wire point, or the two layers a via, or a through pad's far end,
 * joins. A via has no width of its own.
 */
type TraceRouteVertex = {
  point: Point
  /** One or two copper layers. */
  layers: [LayerRef, LayerRef?]
  width: number | undefined
}

/**
 * Splits a trace's route into straight pieces in stored route order, with
 * the copper renderers' layer rules: copper runs between consecutive wire
 * points on the same layer, between a wire point and a via on one of the
 * via's layers, and across a through pad. Copper arriving at a via, or at a
 * through pad's far end, on one of its two layers leaves on the other,
 * adding their Z-distance through the board's stackup. Two vias in a row,
 * as core routes a `pcbPath` between vias, are joined on the layer they
 * share. Each piece is as wide as its start point, or its end point when it
 * starts at a via; a piece from one via to the next keeps the previous
 * piece's width.
 *
 * Consecutive pieces that continue in a straight line on the same copper
 * are joined, so how finely a route is split into points doesn't matter.
 *
 * Null when there is nothing to measure phase skew along: the route has no
 * planar copper, such as a via in pad joining two pads at the same point,
 * or its copper isn't continuous, such as two wire points on different
 * layers with no via between them, or it changes to a layer the board
 * doesn't have, or its length isn't finite.
 */
export function walkTrace({
  route,
  ...layerChangeBoard
}: { route: PcbTraceRoutePoint[] } & LayerChangeBoard): TraceWalk | null {
  const walk = getTraceWalkFromVertices({
    vertices: getTraceRouteVertices({ route }),
    ...layerChangeBoard,
  })
  if (walk === null || walk.steps.length === 0) return null
  if (!Number.isFinite(walk.length)) return null
  return {
    steps: joinStraightSteps({ steps: walk.steps }),
    length: walk.length,
  }
}

/**
 * One step from each route vertex to the next, skipping zero-length ones,
 * with layer change lengths at their ends. Null where the copper isn't
 * continuous.
 */
function getTraceWalkFromVertices({
  vertices,
  ...layerChangeBoard
}: { vertices: TraceRouteVertex[] } & LayerChangeBoard): TraceWalk | null {
  const steps: TraceStep[] = []
  let distance = 0
  let pendingLayerChangeLengthMm = 0
  let layer: LayerRef | undefined
  let previousWidth: number | undefined
  for (const [index, to] of vertices.entries()) {
    const from = vertices[index - 1]
    const arrivingLayer =
      layer ?? getFirstArrivingLayer({ first: to, next: vertices[index + 1] })
    if (!to.layers.includes(arrivingLayer)) return null
    if (from !== undefined) {
      if (from.width !== undefined) previousWidth = from.width
      const length = Math.hypot(
        to.point.x - from.point.x,
        to.point.y - from.point.y,
      )
      if (length > 0) {
        const width =
          from.width ??
          to.width ??
          previousWidth ??
          vertices.slice(index + 1).find((vertex) => vertex.width !== undefined)
            ?.width
        if (width === undefined) return null
        steps.push({
          start: from.point,
          end: to.point,
          layer: arrivingLayer,
          width,
          startDistance: distance,
          length,
          layerChangeLengthBeforeMm: pendingLayerChangeLengthMm,
          layerChangeLengthAfterMm: 0,
        })
        pendingLayerChangeLengthMm = 0
        distance += length
      }
    }
    layer = getDepartingLayer({ vertex: to, arrivingLayer })
    const layerChangeLengthMm = getLayerChangeLength({
      fromLayer: arrivingLayer,
      toLayer: layer,
      ...layerChangeBoard,
    })
    if (layerChangeLengthMm === null) return null
    if (layerChangeLengthMm === 0) continue
    distance += layerChangeLengthMm
    pendingLayerChangeLengthMm += layerChangeLengthMm
    const previous = steps[steps.length - 1]
    if (previous === undefined) continue
    steps[steps.length - 1] = {
      ...previous,
      layerChangeLengthAfterMm:
        previous.layerChangeLengthAfterMm + layerChangeLengthMm,
    }
  }
  return { steps, length: distance }
}

/**
 * The layer the walk starts on at the route's first point: a wire point's
 * own layer, or, at a via, the one of its two layers that leaves the other
 * for the next point, whichever way the via is stored.
 */
function getFirstArrivingLayer({
  first,
  next,
}: {
  first: TraceRouteVertex
  next: TraceRouteVertex | undefined
}): LayerRef {
  const [fromLayer, toLayer] = first.layers
  if (toLayer === undefined || next === undefined) return fromLayer
  if (next.layers.includes(toLayer)) return fromLayer
  return toLayer
}

/** The layer copper leaves a vertex on: a wire point's own layer, or the other of the two layers a via joins. */
function getDepartingLayer({
  vertex,
  arrivingLayer,
}: {
  vertex: TraceRouteVertex
  arrivingLayer: LayerRef
}): LayerRef {
  const [fromLayer, toLayer] = vertex.layers
  if (toLayer !== undefined && fromLayer === arrivingLayer) return toLayer
  return fromLayer
}

/** The steps with each one that carries straight on from the one before, with no via between, joined to it. */
function joinStraightSteps({ steps }: { steps: TraceStep[] }): TraceStep[] {
  const joined: TraceStep[] = []
  for (const step of steps) {
    const previous = joined[joined.length - 1]
    if (
      previous === undefined ||
      step.layerChangeLengthBeforeMm > 0 ||
      !continuesStraight({ previous, next: step })
    ) {
      joined.push(step)
      continue
    }
    joined[joined.length - 1] = {
      ...previous,
      end: step.end,
      length: previous.length + step.length,
      layerChangeLengthAfterMm: step.layerChangeLengthAfterMm,
    }
  }
  return joined
}

/** Cosine above which two steps count as one straight line (about 0.003°). */
const STRAIGHT_COSINE = 1 - 1e-9

/** True when `next` carries on from `previous` in a straight line on the same layer and width. */
function continuesStraight({
  previous,
  next,
}: {
  previous: TraceStep
  next: TraceStep
}): boolean {
  if (previous.layer !== next.layer || previous.width !== next.width) {
    return false
  }
  const cosine =
    ((previous.end.x - previous.start.x) * (next.end.x - next.start.x) +
      (previous.end.y - previous.start.y) * (next.end.y - next.start.y)) /
    (previous.length * next.length)
  return cosine >= STRAIGHT_COSINE
}

/** The same copper walked from the other end. Each step keeps its layer and width. */
export function reverseWalk(walk: TraceWalk): TraceWalk {
  return {
    length: walk.length,
    steps: walk.steps
      .map((step) => ({
        ...step,
        start: step.end,
        end: step.start,
        startDistance: walk.length - step.startDistance - step.length,
        layerChangeLengthBeforeMm: step.layerChangeLengthAfterMm,
        layerChangeLengthAfterMm: step.layerChangeLengthBeforeMm,
      }))
      .reverse(),
  }
}

/** The route's points in order, each with the layers copper joins there. */
function getTraceRouteVertices({
  route,
}: {
  route: PcbTraceRoutePoint[]
}): TraceRouteVertex[] {
  const vertices: TraceRouteVertex[] = []
  for (const routePoint of route) {
    if (routePoint.route_type === "wire") {
      vertices.push({
        point: { x: routePoint.x, y: routePoint.y },
        layers: [routePoint.layer],
        width: routePoint.width,
      })
      continue
    }
    if (routePoint.route_type === "via") {
      vertices.push({
        point: { x: routePoint.x, y: routePoint.y },
        layers: [routePoint.from_layer, routePoint.to_layer],
        width: undefined,
      })
      continue
    }
    // A through-pad point is a straight run across the pad on its start
    // layer, whose far end joins its start and end layers like a via.
    vertices.push({
      point: routePoint.start,
      layers: [routePoint.start_layer],
      width: routePoint.width,
    })
    vertices.push({
      point: routePoint.end,
      layers: [routePoint.start_layer, routePoint.end_layer],
      width: routePoint.width,
    })
  }
  return vertices
}
