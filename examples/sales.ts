import { Chart } from "@gaganref/tanstack-charts-effect"
import { defineChart, lineY } from "@tanstack/charts"
import { scaleLinear } from "@tanstack/charts/scales/linear"
import { scalePoint } from "@tanstack/charts/scales/point"
import { tooltip } from "@tanstack/charts/tooltip"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"

export const SalesEvent = UiSchema.TaggedEnum({
  OpenedMonth: { month: Schema.String, series: Schema.String },
})

/** Two lines with one Effect UI tooltip for each month. */
export const SalesChart = Chart.make({
  name: "SalesChart",
  props: Schema.Struct({
    rows: Schema.Array(Schema.Struct({ month: Schema.String, net: Schema.Number, gross: Schema.Number })),
    locale: Schema.String,
    currency: Schema.String,
    breakTooltip: Schema.Boolean,
  }),
  events: SalesEvent,
  options: ({ rows, locale, currency }) => {
    const money = new Intl.NumberFormat(locale, { style: "currency", currency })
    return {
      ariaLabel: "Net and gross sales by month",
      height: 280,
      definition: defineChart({
        marks: (["net", "gross"] as const).map((series) =>
          lineY(rows, {
            id: series,
            key: "month",
            z: () => series,
            x: "month",
            y: series,
            stroke: `var(--${series})`,
            points: true,
          })
        ),
        scales: { x: { scale: () => scalePoint<string>().padding(0.4) }, y: { scale: scaleLinear } },
        focus: "group-x",
        tooltip: {
          use: tooltip,
          formatGroup: (points) => points.map((point) => `${point.markId}: ${money.format(point.yValue)}`).join("\n"),
        },
      }),
    }
  },
  renderTooltipBody: (h, tip) => {
    if (tip.props.breakTooltip) throw new Error("The example broke this tooltip on purpose")
    const point = tip.primaryPoint
    if (!point) return h.text("")
    const money = new Intl.NumberFormat(tip.props.locale, { style: "currency", currency: tip.props.currency })
    return h.div.class("card").children(
      h.strong(point.datum.month),
      tip.points.map((row) => h.p.key(row.markId).children(`${row.markId}: ${money.format(row.yValue)}`)),
      tip.pinned &&
        h.button
          .attr("type", "button")
          .on("click", tip.emit(SalesEvent.OpenedMonth({ month: point.datum.month, series: point.markId })))
          .children(`Open ${point.markId}`),
      tip.pinned && h.button.attr("type", "button").on("click", tip.dismiss).children("Close")
    )
  },
})
