import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbTrace } from "circuit-json"
import { getDifferentialPairPhaseSkew } from "lib/index"
import {
  DETOUR_EXTRA_LENGTH,
  renderDirectedPairBoard,
} from "tests/fixtures/directed-pair-board"
import { phaseSkewAtX } from "tests/fixtures/segment-at-x"

test("an output port attached only to the end wire's start_pcb_port_id walks from that end", async () => {
  const renderedJson = await renderDirectedPairBoard({
    outputSide: "positive",
  })
  const circuitJson: AnyCircuitElement[] = renderedJson.map((element) => {
    if (element.type !== "pcb_trace") return element
    const lastIndex = element.route.length - 1
    const updatedRoute = element.route.map((routePoint, index) => {
      if (routePoint.route_type !== "wire") return routePoint
      if (index === 0) {
        const { start_pcb_port_id: _startPort, ...withoutStart } = routePoint
        return withoutStart
      }
      if (index === lastIndex && routePoint.end_pcb_port_id !== undefined) {
        const { end_pcb_port_id: endPort, ...restPoint } = routePoint
        return { ...restPoint, start_pcb_port_id: endPort }
      }
      return routePoint
    })
    return { ...element, route: updatedRoute } satisfies PcbTrace
  })

  const [pair] = getDifferentialPairPhaseSkew({ circuitJson })
  expect(pair).toBeDefined()
  if (!pair) return
  expect(phaseSkewAtX({ segments: pair.positive_trace.segments, x: 11 })).toBe(
    0,
  )
  expect(
    phaseSkewAtX({ segments: pair.positive_trace.segments, x: 0 }),
  ).toBeCloseTo(DETOUR_EXTRA_LENGTH, 5)
})
