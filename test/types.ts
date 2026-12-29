// Compile-time contract. `tsc` checks this file, and nothing runs it.
import { Chart } from "@gaganref/tanstack-charts-effect"
import { defineChart, dot } from "@tanstack/charts"
import { canvasChartRenderer } from "@tanstack/charts/canvas"
import { scaleLinear } from "@tanstack/charts/scales/linear"
import { Context, Effect, Schema } from "effect"
import type { Component } from "effect/ui"

class Unit extends Context.Service<Unit, { readonly unit: string }>()("Unit") {}

const props = Schema.Struct({
  rows: Schema.Array(Schema.Struct({ x: Schema.Number, y: Schema.Number, id: Schema.String })),
})
type Props = typeof props.Type

const plot = ({ rows }: Props) =>
  defineChart({
    marks: [dot(rows, { x: "x", y: "y" })],
    scales: { x: { scale: scaleLinear }, y: { scale: scaleLinear } },
  })

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false
const equal = <A, B>(_: Equal<A, B>) => {}

const Plain = Chart.make({
  name: "Plain",
  props,
  renderer: canvasChartRenderer,
  options: (props) => ({ ariaLabel: "Plain", definition: plot(props) }),
  renderTooltipBody: (h, tip) => {
    // @ts-expect-error a chart without events has nothing to emit
    tip.emit("opened")
    equal<typeof tip.props, Props>(true)
    // @ts-expect-error rows have no `unit`
    tip.primaryPoint?.datum.unit
    return h.p(tip.primaryPoint?.datum.id ?? "")
  },
})
equal<Component.Requirements<typeof Plain>, never>(true)

const Selectable = Chart.make({
  name: "Selectable",
  props,
  events: Schema.Struct({ id: Schema.String }),
  options: (props) => ({ ariaLabel: "Selectable", definition: plot(props) }),
  onSelect: (point) => (point ? { id: point.datum.id } : undefined),
  renderTooltipBody: (h, tip) => {
    // @ts-expect-error the event needs a string id
    tip.emit({ id: 1 })
    return h.button.on("click", tip.emit({ id: "a" })).children("Open")
  },
})
equal<Component.Requirements<typeof Selectable>, never>(true)

const FromKey = Chart.make({
  name: "FromKey",
  props,
  setup: Unit,
  options: (props, { unit }) => ({ ariaLabel: unit, definition: plot(props) }),
})
equal<Component.Requirements<typeof FromKey>, Unit>(true)

const FromPipeline = Chart.make({
  name: "FromPipeline",
  props,
  setup: Unit.pipe(Effect.map((service) => service.unit)),
  options: (props, unit) => {
    equal<typeof unit, string>(true)
    return { ariaLabel: unit, definition: plot(props) }
  },
  renderTooltipBody: (h, tip) => h.p(tip.primaryPoint?.datum.id ?? ""),
})
equal<Component.Requirements<typeof FromPipeline>, Unit>(true)

Chart.make({
  name: "NoLabel",
  props,
  // @ts-expect-error `ariaLabel` is required
  options: (props) => ({ definition: plot(props) }),
})

Chart.make({
  name: "HostCallback",
  props,
  // @ts-expect-error the component owns the host's callbacks
  options: (props) => ({ ariaLabel: "Host", definition: plot(props), onRender: () => {} }),
})

Chart.make({
  name: "SelectWithoutEvents",
  props,
  options: (props) => ({ ariaLabel: "Select", definition: plot(props) }),
  // @ts-expect-error `onSelect` needs `events`
  onSelect: () => "picked",
})

Chart.make({
  name: "WrongEvent",
  props,
  events: Schema.Struct({ id: Schema.String }),
  options: (props) => ({ ariaLabel: "Wrong", definition: plot(props) }),
  // @ts-expect-error the event needs a string id
  onSelect: () => ({ id: 1 }),
})

Chart.make({
  name: "FailingSetup",
  props,
  // @ts-expect-error `setup` handles its own errors
  setup: Effect.fail("offline"),
  options: (props: Props) => ({ ariaLabel: "Failing", definition: plot(props) }),
})

Chart.make({
  name: "InlineDataFirstSetup",
  props,
  setup: Effect.map(Unit, (service) => service.unit),
  // @ts-expect-error TypeScript infers `unknown` here, never `any`
  options: (props, unit) => ({ ariaLabel: unit, definition: plot(props) }),
})
