import { expect, test } from "bun:test"
import { cju } from "@tscircuit/circuit-json-util"
import type { AnyCircuitElement, LayerRef } from "circuit-json"
import { getLayerChangeLength } from "lib/get-layer-change-length"
import { getDifferentialPairPhaseSkew } from "lib/index"
import { createBasicAutorouter } from "tests/fixtures/create-basic-autorouter"
import { renderCircuit } from "tests/fixtures/render-circuit"

function renderRoutedLayerBoard({
  layers,
  routedLayer,
}: {
  layers: 1 | 2 | 4
  routedLayer: LayerRef
}): Promise<AnyCircuitElement[]> {
  return renderCircuit(
    <board
      width="24mm"
      height="6mm"
      layers={layers}
      autorouter={{
        algorithmFn: createBasicAutorouter(async (simpleRouteJson) =>
          simpleRouteJson.connections.map((connection, index) => {
            const [start, end] = connection.pointsToConnect
            if (!start || !end) {
              throw new Error("Expected connection endpoints")
            }
            return {
              type: "pcb_trace" as const,
              pcb_trace_id: `trace_${index}`,
              connection_name: connection.name,
              source_trace_id: connection.source_trace_id,
              route: [
                {
                  ...start,
                  layer: routedLayer,
                  route_type: "wire" as const,
                  width: 0.15,
                },
                {
                  ...end,
                  layer: routedLayer,
                  route_type: "wire" as const,
                  width: 0.15,
                },
              ],
            }
          }),
        ),
      }}
    >
      <testpoint
        name="P1"
        footprintVariant="pad"
        padDiameter="0.3mm"
        doNotPlace
        pcbX={-9}
        pcbY={0.3}
      />
      <testpoint
        name="P2"
        footprintVariant="pad"
        padDiameter="0.3mm"
        doNotPlace
        pcbX={9}
        pcbY={0.3}
      />
      <testpoint
        name="N1"
        footprintVariant="pad"
        padDiameter="0.3mm"
        doNotPlace
        pcbX={-9}
        pcbY={-0.3}
      />
      <testpoint
        name="N2"
        footprintVariant="pad"
        padDiameter="0.3mm"
        doNotPlace
        pcbX={9}
        pcbY={-0.3}
      />
      <trace name="DP" from=".P1 > .pin1" to=".P2 > .pin1" />
      <trace name="DN" from=".N1 > .pin1" to=".N2 > .pin1" />
      <differentialpair
        name="PAIR"
        positiveConnection="DP"
        negativeConnection="DN"
        pcbTraceGap="0.45mm"
      />
    </board>,
  )
}

test("a planar pair routed on a copper layer the board lacks is skipped", async () => {
  expect(
    getLayerChangeLength({
      fromLayer: "inner1",
      toLayer: "inner1",
      pcbStackup: null,
      boardThickness: 1.6,
      copperLayerCount: 2,
    }),
  ).toBeNull()
  expect(
    getLayerChangeLength({
      fromLayer: "bottom",
      toLayer: "bottom",
      pcbStackup: null,
      boardThickness: 1.6,
      copperLayerCount: 1,
    }),
  ).toBeNull()
  expect(
    getLayerChangeLength({
      fromLayer: "top",
      toLayer: "top",
      pcbStackup: null,
      boardThickness: 1.6,
      copperLayerCount: 1,
    }),
  ).toBe(0)

  const twoLayerInnerJson = await renderRoutedLayerBoard({
    layers: 2,
    routedLayer: "inner1",
  })
  const db = cju(twoLayerInnerJson)
  expect(db.pcb_board.list()[0]?.num_layers).toBe(2)
  expect(
    getDifferentialPairPhaseSkew({ circuitJson: twoLayerInnerJson }),
  ).toEqual([])

  const oneLayerBottomJson = await renderRoutedLayerBoard({
    layers: 1,
    routedLayer: "bottom",
  })
  expect(
    getDifferentialPairPhaseSkew({ circuitJson: oneLayerBottomJson }),
  ).toEqual([])

  const oneLayerTopJson = await renderRoutedLayerBoard({
    layers: 1,
    routedLayer: "top",
  })
  expect(
    getDifferentialPairPhaseSkew({ circuitJson: oneLayerTopJson }),
  ).toHaveLength(1)

  const fourLayerInnerJson = await renderRoutedLayerBoard({
    layers: 4,
    routedLayer: "inner1",
  })
  expect(
    getDifferentialPairPhaseSkew({ circuitJson: fourLayerInnerJson }),
  ).toHaveLength(1)
})
