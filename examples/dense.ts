import { Chart } from "@gaganref/tanstack-charts-effect"
import { defineChart, dot } from "@tanstack/charts"
import { canvasChartRenderer } from "@tanstack/charts/canvas"
import { scaleLinear } from "@tanstack/charts/scales/linear"
import { tooltip } from "@tanstack/charts/tooltip"
import { Schema } from "effect"

const props = Schema.Struct({
  rows: Schema.Array(Schema.Struct({ id: Schema.Number, x: Schema.Number, y: Schema.Number })),
})
type Rows = typeof props.Type["rows"]

const scales = { x: { scale: scaleLinear }, y: { scale: scaleLinear } }
const dots = (rows: Rows) => dot(rows, { key: "id", x: "x", y: "y", r: 2, fill: "var(--gross)" })

/** Everything is SVG. */
export const SvgDots = Chart.make({
  name: "SvgDots",
  props,
  options: ({ rows }) => ({
    ariaLabel: "Points drawn with SVG",
    aspectRatio: 2,
    definition: defineChart({ marks: [dots(rows)], scales, tooltip }),
  }),
})

/** Everything is Canvas. */
export const CanvasDots = Chart.make({
  name: "CanvasDots",
  props,
  renderer: canvasChartRenderer,
  options: ({ rows }) => ({
    ariaLabel: "Points drawn with Canvas",
    aspectRatio: 2,
    definition: defineChart({ marks: [dots(rows)], scales, tooltip }),
  }),
})

/** The dots are Canvas, and the axes stay SVG. */
export const MixedDots = Chart.make({
  name: "MixedDots",
  props,
  options: ({ rows }) => ({
    ariaLabel: "Canvas points with SVG axes",
    aspectRatio: 2,
    definition: defineChart({
      marks: [dot(rows, { key: "id", x: "x", y: "y", r: 2, fill: "var(--gross)", renderer: canvasChartRenderer })],
      scales,
      tooltip,
    }),
  }),
})
