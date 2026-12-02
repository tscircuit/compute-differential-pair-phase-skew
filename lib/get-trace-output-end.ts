import type { CircuitJsonUtilObjects } from "@tscircuit/circuit-json-util"
import type { PcbPort, PcbTrace, Point } from "circuit-json"

/**
 * Which end of `trace` is connected to an output port (`source_port.is_output`),
 * or null unless exactly one end port is an output.
 */
export function getTraceOutputEnd({
  trace,
  db,
}: {
  trace: PcbTrace
  db: CircuitJsonUtilObjects
}): "start" | "end" | null {
  const firstPoint = trace.route[0]
  const lastPoint = trace.route[trace.route.length - 1]
  if (firstPoint === undefined || lastPoint === undefined) return null

  const startPos: Point =
    firstPoint.route_type === "through_pad"
      ? firstPoint.start
      : { x: firstPoint.x, y: firstPoint.y }
  const endPos: Point =
    lastPoint.route_type === "through_pad"
      ? lastPoint.end
      : { x: lastPoint.x, y: lastPoint.y }

  let startPcbPortId: PcbPort["pcb_port_id"] | undefined
  let endPcbPortId: PcbPort["pcb_port_id"] | undefined
  for (const [index, point] of trace.route.entries()) {
    if (point.route_type !== "wire") continue
    const atStart = point.x === startPos.x && point.y === startPos.y
    const atEnd = point.x === endPos.x && point.y === endPos.y
    const isLast = index === trace.route.length - 1
    if (
      atStart &&
      startPcbPortId === undefined &&
      (!isLast || trace.route.length === 1)
    ) {
      startPcbPortId = point.start_pcb_port_id
    }
    if (point.end_pcb_port_id !== undefined && (index > 0 || atEnd)) {
      endPcbPortId = point.end_pcb_port_id
    } else if (
      atEnd &&
      trace.route.length > 1 &&
      (!atStart || isLast) &&
      point.start_pcb_port_id !== undefined
    ) {
      endPcbPortId = point.start_pcb_port_id
    }
  }

  const startPort =
    startPcbPortId === undefined ? null : db.pcb_port.get(startPcbPortId)
  const endPort =
    endPcbPortId === undefined ? null : db.pcb_port.get(endPcbPortId)
  const startIsOutput =
    startPort !== null &&
    db.source_port.get(startPort.source_port_id)?.is_output === true
  const endIsOutput =
    endPort !== null &&
    db.source_port.get(endPort.source_port_id)?.is_output === true
  if (startIsOutput === endIsOutput) return null
  if (startIsOutput) return "start"
  return "end"
}
