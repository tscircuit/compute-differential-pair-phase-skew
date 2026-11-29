import { expect, test } from "bun:test"
import { getDifferentialPairPhaseSkew } from "lib/index"
import { type PairPathPoint, renderPairBoard } from "tests/fixtures/pair-board"
import { maximumAbsolutePhaseSkew } from "tests/fixtures/phase-skew-endpoints"
import { phaseSkewAtX, segmentAtX } from "tests/fixtures/segment-at-x"

const SOURCE_PAD_VIA_HOP: PairPathPoint[] = [
  { x: 0, y: 0, via: true, fromLayer: "top", toLayer: "bottom" },
  { x: 12, y: 0, via: true, fromLayer: "bottom", toLayer: "top" },
]

test("a run from a source-pad via to a second via keeps the trace width", async () => {
  const circuitJson = await renderPairBoard({
    positivePath: SOURCE_PAD_VIA_HOP,
    negativePath: SOURCE_PAD_VIA_HOP,
    pcbTraceGap: "0.45mm",
  })
  const [pair] = getDifferentialPairPhaseSkew({ circuitJson })
  expect(pair).toBeDefined()
  if (!pair) return

  for (const segments of [
    pair.positive_trace.segments,
    pair.negative_trace.segments,
  ]) {
    const betweenVias = segmentAtX({ segments, x: -6 })
    expect(betweenVias?.layer).toBe("bottom")
    expect(betweenVias?.width).toBe(0.15)
    expect(phaseSkewAtX({ segments, x: -6 })).toBe(0)
  }
  expect(maximumAbsolutePhaseSkew(pair)).toBe(0)
})
