import { Chart } from "@gaganref/tanstack-charts-effect"
import { defineChart, lineY } from "@tanstack/charts"
import { scaleLinear } from "@tanstack/charts/scales/linear"
import { Schema } from "effect"

/** Throws on its first render, to show that the page's fallback replaces it. */
export const BrokenChart = Chart.make({
  name: "BrokenChart",
  props: Schema.Struct({}),
  options: () => ({
    ariaLabel: "Broken",
    definition: defineChart({
      marks: [
        lineY([{ x: 0 }, { x: 1 }], {
          x: "x",
          y: (): number => {
            throw new Error("The example broke this chart on purpose")
          },
        }),
      ],
      scales: { x: { scale: scaleLinear }, y: { scale: scaleLinear } },
    }),
  }),
})
