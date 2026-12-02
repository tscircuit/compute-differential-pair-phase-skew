import { expect, test } from "bun:test"
import { cju } from "@tscircuit/circuit-json-util"
import type { AnyCircuitElement, PcbTrace } from "circuit-json"
import { getDifferentialPairPhaseSkew } from "lib/index"
import { maximumAbsolutePhaseSkew } from "tests/fixtures/phase-skew-endpoints"
import { PairBoard, type PairPathPoint } from "tests/fixtures/pair-board"
import { renderCircuit } from "tests/fixtures/render-circuit"

const VIA_HOP: PairPathPoint[] = [
  { x: 6, y: 0, via: true, fromLayer: "top", toLayer: "bottom" },
  { x: 18, y: 0, via: true, fromLayer: "bottom", toLayer: "top" },
]

test("uses the partner trace's board when positive lacks an owner and skips cross-board panel pairs", async () => {
  const panelJson = await renderCircuit(
    <panel width="100mm" height="50mm" layoutMode="grid">
      <PairBoard
        pairName="THICK"
        subcircuitName="BOARD_THICK"
        positivePath={[]}
        negativePath={VIA_HOP}
        pcbTraceGap="0.45mm"
        thickness="1.6mm"
      />
      <PairBoard
        pairName="THIN"
        subcircuitName="BOARD_THIN"
        positivePath={[]}
        negativePath={VIA_HOP}
        pcbTraceGap="0.45mm"
        thickness="0.8mm"
      />
    </panel>,
  )

  const db = cju(panelJson)
  const thickBus = db.source_bus.getWhere({ name: "THICK" })
  const thinBus = db.source_bus.getWhere({ name: "THIN" })
  expect(thickBus?.differential_pair).toBeDefined()
  expect(thinBus?.differential_pair).toBeDefined()
  if (!thickBus?.differential_pair || !thinBus?.differential_pair) return

  const thinPositiveSourceTraceId =
    thinBus.differential_pair.positive_source_trace_id
  const thickPositiveSourceTraceId =
    thickBus.differential_pair.positive_source_trace_id

  const thinNegativeFallbackJson: AnyCircuitElement[] = panelJson.map(
    (element) => {
      if (element.type !== "pcb_trace") return element
      if (element.source_trace_id === thinPositiveSourceTraceId) {
        const {
          subcircuit_id: _subcircuitId,
          pcb_group_id: _groupId,
          pcb_component_id: _componentId,
          ...unownedTrace
        } = element
        return unownedTrace satisfies PcbTrace
      }
      return element
    },
  )

  const fallbackPairs = getDifferentialPairPhaseSkew({
    circuitJson: thinNegativeFallbackJson,
  })
  const thinPair = fallbackPairs.find(
    (pair) => pair.source_bus_id === thinBus.source_bus_id,
  )
  expect(thinPair).toBeDefined()
  if (!thinPair) return
  expect(maximumAbsolutePhaseSkew(thinPair)).toBeCloseTo(1.6, 5)

  const crossBoardJson: AnyCircuitElement[] = panelJson.map((element) => {
    if (
      element.type !== "source_bus" ||
      element.source_bus_id !== thinBus.source_bus_id
    ) {
      return element
    }
    if (!element.differential_pair) return element
    return {
      ...element,
      differential_pair: {
        ...element.differential_pair,
        positive_source_trace_id: thickPositiveSourceTraceId,
      },
    }
  })

  const crossPairs = getDifferentialPairPhaseSkew({
    circuitJson: crossBoardJson,
  })
  expect(
    crossPairs.some((pair) => pair.source_bus_id === thinBus.source_bus_id),
  ).toBe(false)
})
