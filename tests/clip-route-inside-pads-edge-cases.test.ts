import { cju } from "@tscircuit/circuit-json-util"
import { expect, test } from "bun:test"
import { getDifferentialPairPhaseSkew } from "../lib"
import { clipRouteInsidePads } from "../lib/clip-route-inside-pads"
import {
  getPadOutlineExitPoint,
  getSmtPadOutline,
} from "../lib/get-pad-outline"
import { renderPairBoard } from "./fixtures/pair-board"
import { maximumAbsolutePhaseSkew } from "./fixtures/phase-skew-endpoints"

test("clips intra-via copper jogs using standalone/imported pcb_via outer_diameter when pcb_trace_id is omitted", async () => {
  // Imported KiCad/Altium boards and manually placed vias emit pcb_via without pcb_trace_id,
  // and route via points without outer_diameter. Without resolving the coincident spanning pcb_via,
  // a jog hidden inside the via pad creates false phase skew between P and N.
  const via = {
    x: 12,
    y: 0,
    via: true,
    fromLayer: "top",
    toLayer: "bottom",
  } as const
  const baseCircuitJson = await renderPairBoard({
    positivePath: [{ x: 11.87, y: 0 }, { x: 11.9, y: 0.07 }, via],
    negativePath: [{ x: 11.87, y: 0 }, via],
    pcbTraceGap: "0.45mm",
  })
  // Strip pcb_trace_id from pcb_via records and outer_diameter from route via points
  // to reproduce imported KiCad/Altium Circuit JSON output.
  const importedStyleCircuitJson = baseCircuitJson.map((el: any) => {
    if (el.type === "pcb_via") {
      const { pcb_trace_id: _omitted, ...rest } = el
      return rest
    }
    if (el.type === "pcb_trace" && Array.isArray(el.route)) {
      return {
        ...el,
        route: el.route.map((pt: any) => {
          if (pt.route_type !== "via") return pt
          const { outer_diameter: _omittedDiameter, ...restPt } = pt
          return restPt
        }),
      }
    }
    return el
  })

  const [pair] = getDifferentialPairPhaseSkew({
    circuitJson: importedStyleCircuitJson,
  })
  expect(pair).toBeDefined()
  expect(pair!.positive_trace.segments.at(-1)?.end_length_difference_mm).toBe(0)
  expect(maximumAbsolutePhaseSkew(pair!)).toBe(0)

  // Also verify direct clipRouteInsidePads behavior when a non-spanning blind via shares (x, y)
  const db = cju([
    {
      type: "pcb_via",
      pcb_via_id: "blind_via_other_layers",
      x: 5,
      y: 0.25,
      outer_diameter: 0.2,
      hole_diameter: 0.1,
      layers: ["inner1", "inner2"],
    },
    {
      type: "pcb_via",
      pcb_via_id: "spanning_via_pos",
      x: 5,
      y: 0.25,
      outer_diameter: 0.8,
      hole_diameter: 0.4,
      layers: ["top", "bottom"],
    },
  ] as any)
  const clipped = clipRouteInsidePads({
    route: [
      { route_type: "wire", x: 0, y: 0.25, width: 0.15, layer: "top" },
      { route_type: "wire", x: 4.8, y: 0.25, width: 0.15, layer: "top" },
      { route_type: "wire", x: 4.8, y: 0.4, width: 0.15, layer: "top" },
      {
        route_type: "via",
        x: 5,
        y: 0.25,
        from_layer: "top",
        to_layer: "bottom",
      },
      { route_type: "wire", x: 5, y: 0.25, width: 0.15, layer: "bottom" },
      { route_type: "wire", x: 10, y: 0.25, width: 0.15, layer: "bottom" },
    ],
    db,
    pcbTraceId: "trace_pos",
  })
  expect(
    clipped.some(
      (pt) => pt.route_type === "wire" && pt.x === 4.8 && pt.y === 0.4,
    ),
  ).toBe(false)
})

test("handles duplicate vertices in polygon pad outlines and outside start points cleanly", () => {
  const polygonOutline = getSmtPadOutline({
    type: "pcb_smtpad",
    pcb_smtpad_id: "pad_dup_vertex",
    shape: "polygon",
    layer: "top",
    points: [
      { x: -1, y: -0.5 },
      { x: -1, y: -0.5 }, // duplicate vertex from imported BRep contour
      { x: 1, y: -0.5 },
      { x: 1, y: 0.5 },
      { x: -1, y: 0.5 },
    ],
  })

  const exit = getPadOutlineExitPoint({
    padOutline: polygonOutline,
    start: { x: 0, y: 0 },
    end: { x: 3, y: 0 },
  })
  expect(exit).not.toBeNull()
  expect(exit!.x).toBeCloseTo(1, 6)
  expect(exit!.y).toBeCloseTo(0, 6)

  // Start point outside the pad outline must return null instead of a bogus exit at start
  const rectOutline = getSmtPadOutline({
    type: "pcb_smtpad",
    pcb_smtpad_id: "pad_rect",
    shape: "rect",
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    layer: "top",
  })
  expect(
    getPadOutlineExitPoint({
      padOutline: rectOutline,
      start: { x: 2, y: 0 },
      end: { x: 4, y: 0 },
    }),
  ).toBeNull()
})
