// Compile-time contract. `tsc` checks this file, and nothing runs it.
import { Chart } from "@gaganref/tanstack-charts-effect"
import {
  defineChart,
  dot,
  type ChartCursorPresentation,
  type ChartPoint,
  type ChartRenderer,
  type ChartScene,
  type ChartSurface,
} from "@tanstack/charts"
import { canvasChartRenderer, createCanvasChartRenderer } from "@tanstack/charts/canvas"
import { scaleLinear } from "@tanstack/charts/scales/linear"
import { createSvgChartRenderer, svgChartRenderer } from "@tanstack/charts/svg/renderer"
import { Context, Effect, Layer, Schema } from "effect"
import type { Component } from "effect/ui"
import { BrowserHost } from "effect/ui/html"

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

const Scoped = Chart.make({
  name: "Scoped",
  props,
  setup: Effect.acquireRelease(Effect.succeed("Scoped"), () => Effect.void),
  options: (props, ariaLabel) => ({ ariaLabel, definition: plot(props) }),
})
equal<Component.Requirements<typeof Scoped>, never>(true)
export const launchScoped = (node: HTMLElement) =>
  Effect.runFork(Layer.launch(BrowserHost.mount(Scoped, { rows: [] }, node)))

class Theme extends Context.Service<Theme, { readonly label: string }>()("Theme") {}
const Mixed = Chart.make({
  name: "Mixed",
  props,
  setup: Effect.gen(function*() {
    const { unit } = yield* Unit
    const { label } = yield* Theme
    return yield* Effect.acquireRelease(Effect.succeed(`${label} ${unit}`), () => Effect.void)
  }),
  options: (props, ariaLabel) => ({ ariaLabel, definition: plot(props) }),
})
equal<Component.Requirements<typeof Mixed>, Unit | Theme>(true)
export const launchMixed = (node: HTMLElement) => {
  const app = Layer.launch(BrowserHost.mount(Mixed, { rows: [] }, node))
  // @ts-expect-error `Unit` and `Theme` are missing
  Effect.runFork(app)
  const unit = Layer.succeed(Unit, { unit: "ms" })
  // @ts-expect-error `Theme` is still missing
  Effect.runFork(app.pipe(Effect.provide(unit)))
  return Effect.runFork(app.pipe(Effect.provide([unit, Layer.succeed(Theme, { label: "Latency" })])))
}

type Row = Props["rows"][number]

// A renderer narrows nothing: the tooltip still gets the definition's points.
Chart.make({
  name: "Svg",
  props,
  renderer: svgChartRenderer,
  options: (props) => ({ ariaLabel: "Renderer", definition: plot(props) }),
  renderTooltipBody: (h, tip) => {
    equal<typeof tip.points, ReadonlyArray<ChartPoint<Row, number, number>>>(true)
    return h.text("")
  },
})

Chart.make({
  name: "Canvas",
  props,
  renderer: canvasChartRenderer,
  options: (props) => ({ ariaLabel: "Renderer", definition: plot(props) }),
  renderTooltipBody: (h, tip) => {
    equal<typeof tip.points, ReadonlyArray<ChartPoint<Row, number, number>>>(true)
    return h.text("")
  },
})

Chart.make({
  name: "TypedSvg",
  props,
  renderer: createSvgChartRenderer<Row, number, number>(),
  options: (props) => ({ ariaLabel: "Renderer", definition: plot(props) }),
  renderTooltipBody: (h, tip) => {
    equal<typeof tip.points, ReadonlyArray<ChartPoint<Row, number, number>>>(true)
    return h.text("")
  },
})

const wrapped = {
  ...svgChartRenderer,
  mount: (...args: Parameters<typeof svgChartRenderer.mount>) => ({ ...svgChartRenderer.mount(...args), layers: [] }),
}
Chart.make({
  name: "WrappedSvg",
  props,
  renderer: wrapped,
  options: (props) => ({ ariaLabel: "Renderer", definition: plot(props) }),
  renderTooltipBody: (h, tip) => {
    equal<typeof tip.points, ReadonlyArray<ChartPoint<Row, number, number>>>(true)
    return h.text("")
  },
})

Chart.make({
  name: "SvgWithSetup",
  props,
  setup: Unit,
  renderer: svgChartRenderer,
  options: (props, { unit }) => ({ ariaLabel: unit, definition: plot(props) }),
  renderTooltipBody: (h, tip) => {
    equal<typeof tip.points, ReadonlyArray<ChartPoint<Row, number, number>>>(true)
    return h.text("")
  },
})

Chart.make({
  name: "TypedCanvasWithSetup",
  props,
  setup: Unit,
  renderer: createCanvasChartRenderer<Row, number, number>(),
  options: (props, { unit }) => ({ ariaLabel: unit, definition: plot(props) }),
  renderTooltipBody: (h, tip) => {
    equal<typeof tip.points, ReadonlyArray<ChartPoint<Row, number, number>>>(true)
    return h.text("")
  },
})

Chart.make({
  name: "OtherDatum",
  props,
  renderer: null! as ChartRenderer<{ readonly expected: string }, number, number>,
  // @ts-expect-error rows have no `expected`
  options: (props) => ({ ariaLabel: "Renderer", definition: plot(props) }),
})

Chart.make({
  name: "OtherDatumWithSetup",
  props,
  setup: Unit,
  renderer: null! as ChartRenderer<{ readonly expected: string }, number, number>,
  // @ts-expect-error rows have no `expected`
  options: (props, { unit }) => ({ ariaLabel: unit, definition: plot(props) }),
})

Chart.make({
  name: "OtherX",
  props,
  renderer: null! as ChartRenderer<Row, Date, number>,
  // @ts-expect-error x is a number
  options: (props) => ({ ariaLabel: "Renderer", definition: plot(props) }),
})

Chart.make({
  name: "OtherY",
  props,
  renderer: null! as ChartRenderer<Row, number, string>,
  // @ts-expect-error y is a number
  options: (props) => ({ ariaLabel: "Renderer", definition: plot(props) }),
})

Chart.make({
  name: "OtherDatumWithoutParameters",
  props,
  renderer: null! as ChartRenderer<{ readonly expected: string }, number, number>,
  // @ts-expect-error rows have no `expected`
  options: () => ({ ariaLabel: "Renderer", definition: plot({ rows: [] }) }),
})

// @ts-expect-error its points would lack `x` and `y`
Chart.make({
  name: "PartOfTheDatum",
  props,
  renderer: null! as ChartRenderer<{ readonly id: string }, number, number>,
  options: (props) => ({ ariaLabel: "Renderer", definition: plot(props) }),
})

type DateRow = { readonly x: Date; readonly y: number }
type DateSurface = ChartSurface<DateRow, Date, number>
type RowSurface = ChartSurface<Row, number, number>

/** A renderer whose surface is `Base` with some members replaced. */
declare const withSurface: <Base extends ChartSurface<any, any, any>>() => <S extends object>(override: S) =>
  & Omit<typeof svgChartRenderer, "mount">
  & { readonly mount: (...args: Parameters<ChartRenderer["mount"]>) => Omit<Base, keyof S> & S }
const anySurface = withSurface<ChartSurface>()
const rowSurface = withSurface<RowSurface>()
const numeric = { props, options: (props: Props) => ({ ariaLabel: "Numeric", definition: plot(props) }) }

Chart.make({ ...numeric, name: "AnySurface", renderer: anySurface({}) })
Chart.make({ ...numeric, name: "RowSurface", renderer: rowSurface({}) })
Chart.make({
  ...numeric,
  name: "RowListener",
  renderer: rowSurface({ subscribePresentationPoints: null! as NonNullable<RowSurface["subscribePresentationPoints"]> }),
})

// @ts-expect-error `render` draws dates
Chart.make({ ...numeric, name: "DateRender", renderer: anySurface({ render: null! as DateSurface["render"] }) })

Chart.make({
  ...numeric,
  name: "DateCursor",
  // @ts-expect-error `paintFocus` takes a cursor over dates
  renderer: anySurface({
    paintFocus: (_focus: unknown, _pointer: unknown, _cursor?: ChartCursorPresentation<Date, number> | null) => {},
  }),
})

// @ts-expect-error a layer draws dates
Chart.make({ ...numeric, name: "DateLayer", renderer: anySurface({ layers: [null! as DateSurface] }) })

Chart.make({
  ...numeric,
  name: "DatePoints",
  // @ts-expect-error its points are dates
  renderer: rowSurface({ getPresentationPoints: null! as NonNullable<DateSurface["getPresentationPoints"]> }),
})

Chart.make({
  ...numeric,
  name: "DateListener",
  // @ts-expect-error it reports date points
  renderer: rowSurface({ subscribePresentationPoints: null! as NonNullable<DateSurface["subscribePresentationPoints"]> }),
})

// This one drew correctly and threw on the first pointer move.
const readsDatesOnPointerMove = {
  ...svgChartRenderer,
  mount: (container: HTMLElement, requestRender: (force?: boolean) => void) => {
    const surface = svgChartRenderer.mount(container, requestRender)
    return {
      renderer: svgChartRenderer,
      get element() {
        return surface.element
      },
      render: surface.render,
      paintFocus: surface.paintFocus,
      destroy: surface.destroy,
      clientToScene: (scene: ChartScene<DateRow, Date, number>) => ({ x: scene.points[0]!.xValue.getTime(), y: 0 }),
    }
  },
}
Chart.make({
  name: "DateClientToScene",
  props: Schema.Struct({}),
  // @ts-expect-error `clientToScene` reads dates
  renderer: readsDatesOnPointerMove,
  options: () => ({ ariaLabel: "Numeric", definition: plot({ rows: [] }) }),
})
