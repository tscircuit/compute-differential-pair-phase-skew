import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbTraceRoutePoint } from "circuit-json"
import { cutRouteTapers } from "lib/cut-route-tapers"
import { findCoupledRuns } from "lib/find-coupled-runs"
import { getDifferentialPairPhaseSkew } from "lib/index"
import { renderPairBoard } from "tests/fixtures/pair-board"

test("cutRouteTapers ignores non-finite or non-positive taper widths without throwing", () => {
  const nanRoute: PcbTraceRoutePoint[] = [
    {
      route_type: "wire",
      x: 0,
      y: 0,
      layer: "top",
      width: 0.15,
      start_width: Number.NaN,
      end_width: 0.3,
      width_interpolation_mode: "linear",
    },
    { route_type: "wire", x: 5, y: 0, layer: "top", width: 0.15 },
  ]
  const cutNan = cutRouteTapers({ route: nanRoute })
  expect(cutNan).toHaveLength(2)
  expect(cutNan[0]).toMatchObject({ route_type: "wire", width: 0.15 })

  const negRoute: PcbTraceRoutePoint[] = [
    {
      route_type: "wire",
      x: 0,
      y: 0,
      layer: "top",
      width: 0.15,
      start_width: -0.2,
      end_width: 0.3,
      width_interpolation_mode: "linear",
    },
    { route_type: "wire", x: 5, y: 0, layer: "top", width: 0.15 },
  ]
  const cutNeg = cutRouteTapers({ route: negRoute })
  expect(cutNeg).toHaveLength(2)
  expect(cutNeg[0]).toMatchObject({ route_type: "wire", width: 0.15 })

  const infRoute: PcbTraceRoutePoint[] = [
    {
      route_type: "wire",
      x: 0,
      y: 0,
      layer: "top",
      width: 0.15,
      start_width: 0.15,
      end_width: Number.POSITIVE_INFINITY,
      width_interpolation_mode: "linear",
    },
    { route_type: "wire", x: 5, y: 0, layer: "top", width: 0.15 },
  ]
  const cutInf = cutRouteTapers({ route: infRoute })
  expect(cutInf).toHaveLength(2)
  expect(cutInf[0]).toMatchObject({ route_type: "wire", width: 0.15 })
})

test("a pair with a non-finite taper does not throw and break other pairs", async () => {
  const validCircuit = await renderPairBoard({
    positivePath: [],
    negativePath: [],
    pcbTraceGap: "0.45mm",
  })

  const brokenPairElements: AnyCircuitElement[] = [
    {
      type: "source_bus",
      source_bus_id: "broken_bus",
      name: "BROKEN",
      source_trace_ids: ["broken_pos_src", "broken_neg_src"],
      differential_pair: {
        positive_source_trace_id: "broken_pos_src",
        negative_source_trace_id: "broken_neg_src",
        trace_gap: 0.2,
      },
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "broken_pos_pcb",
      source_trace_id: "broken_pos_src",
      route: [
        {
          route_type: "wire",
          x: 0,
          y: 10,
          layer: "top",
          width: 0.15,
          start_width: Number.NaN,
          end_width: 0.3,
          width_interpolation_mode: "quadratic",
        },
        { route_type: "wire", x: 10, y: 10, layer: "top", width: 0.15 },
      ],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "broken_neg_pcb",
      source_trace_id: "broken_neg_src",
      route: [
        { route_type: "wire", x: 0, y: 9.65, layer: "top", width: 0.15 },
        { route_type: "wire", x: 10, y: 9.65, layer: "top", width: 0.15 },
      ],
    },
  ]

  const pairs = getDifferentialPairPhaseSkew({
    circuitJson: [...brokenPairElements, ...validCircuit],
  })
  expect(pairs.length).toBeGreaterThanOrEqual(1)
  expect(pairs.some((pair) => pair.source_bus_id !== "broken_bus")).toBe(true)
})

test("a step with non-finite width does not poison coupling for valid steps", () => {
  const runs = findCoupledRuns({
    positive: [
      {
        start: { x: 0, y: 0 },
        end: { x: 1, y: 0 },
        layer: "top",
        width: Number.NaN,
        startDistance: 0,
        length: 1,
        layerChangeLengthBeforeMm: 0,
        layerChangeLengthAfterMm: 0,
      },
      {
        start: { x: 1, y: 0 },
        end: { x: 10, y: 0 },
        layer: "top",
        width: 0.15,
        startDistance: 1,
        length: 9,
        layerChangeLengthBeforeMm: 0,
        layerChangeLengthAfterMm: 0,
      },
    ],
    negative: [
      {
        start: { x: 1, y: -0.35 },
        end: { x: 10, y: -0.35 },
        layer: "top",
        width: 0.15,
        startDistance: 0,
        length: 9,
        layerChangeLengthBeforeMm: 0,
        layerChangeLengthAfterMm: 0,
      },
    ],
    referenceGapMm: 0.2,
  })
  expect(runs).toHaveLength(1)
  expect(runs[0]!.positiveStartDistanceMm).toBeCloseTo(1, 6)
  expect(runs[0]!.positiveEndDistanceMm).toBeCloseTo(10, 6)
})
