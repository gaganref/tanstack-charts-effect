import { Chart } from "@gaganref/tanstack-charts-effect"
import { defineChart, lineY, type ChartCursorController } from "@tanstack/charts"
import { createChartCursor, cursorHost } from "@tanstack/charts/cursor"
import { scaleLinear } from "@tanstack/charts/scales/linear"
import { tooltip } from "@tanstack/charts/tooltip"
import { Context, Effect, Layer, Schema } from "effect"
import { Component } from "effect/ui"
import { Html } from "effect/ui/html"

class BoardCursor extends Context.Service<BoardCursor, ChartCursorController<number, number>>()(
  "examples/BoardCursor"
) {}

const Rows = Schema.Array(Schema.Struct({ day: Schema.Number, value: Schema.Number }))

const TrendChart = Chart.make({
  name: "TrendChart",
  props: Schema.Struct({ label: Schema.String, rows: Rows }),
  setup: BoardCursor,
  options: ({ label, rows }, cursor) => ({
    ariaLabel: label,
    height: 180,
    definition: defineChart({
      marks: [lineY(rows, { x: "day", y: "value", stroke: "var(--net)", points: true })],
      scales: { x: { scale: scaleLinear }, y: { scale: scaleLinear } },
      cursor: { use: cursorHost, controller: cursor, mode: "focus", match: "x" },
      tooltip,
    }),
  }),
})

/** Charts in one board share a cursor. Each board builds its own. */
export const Board = Html.component({
  name: "Board",
  props: Schema.Struct({ title: Schema.String, visits: Rows, orders: Rows }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: () => null,
  view: (h) =>
    h.div.class("board").children(
      TrendChart(h, { key: "visits", props: { label: `${h.props.title} visits`, rows: h.props.visits } }),
      TrendChart(h, { key: "orders", props: { label: `${h.props.title} orders`, rows: h.props.orders } })
    ),
}).pipe(Component.provide(Layer.effect(BoardCursor, Effect.sync(() => createChartCursor<number, number>())), { local: true }))
