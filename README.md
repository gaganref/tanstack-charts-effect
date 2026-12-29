# @gaganref/tanstack-charts-effect

[TanStack Charts](https://tanstack.com/charts) for Effect UI. You write a native TanStack chart definition, and `Chart.make` turns it into an Effect UI component with Schema props, typed events, and optional tooltips drawn with Effect UI.

## Install

The package is not on npm yet. Until it is published, build it from this repository. You need Node.js 26 and pnpm.

1. In a clone of this repository, build the tarball:

   ```bash
   pnpm install --frozen-lockfile
   pnpm pack
   ```

2. In your app, install the tarball and its peers. Replace `../tanstack-charts-effect` with the path to your clone:

   ```bash
   npm install ../tanstack-charts-effect/gaganref-tanstack-charts-effect-0.1.0.tgz @tanstack/charts effect
   ```

After the package is published, this command will replace both steps:

```bash
npm install @gaganref/tanstack-charts-effect @tanstack/charts effect
```

The package needs `effect` 4.2.1 or later in version 4, and `@tanstack/charts` 1.6.1 or later in version 1. It is ESM only. Effect UI is marked experimental upstream, so a minor release of `effect` can break this package.

## Draw a chart

```ts
import { Chart } from "@gaganref/tanstack-charts-effect"
import { defineChart, lineY } from "@tanstack/charts"
import { scaleLinear } from "@tanstack/charts/scales/linear"
import { Effect, Layer, Schema } from "effect"
import { BrowserHost } from "effect/ui/html"

const VisitsChart = Chart.make({
  name: "VisitsChart",
  props: Schema.Struct({
    label: Schema.String,
    rows: Schema.Array(Schema.Struct({ day: Schema.Number, visits: Schema.Number })),
  }),
  options: ({ label, rows }) => ({
    ariaLabel: label,
    height: 240,
    definition: defineChart({
      marks: [lineY(rows, { x: "day", y: "visits", points: true })],
      scales: { x: { scale: scaleLinear }, y: { scale: scaleLinear } },
    }),
  }),
})

const props = { label: "Visits by day", rows: [{ day: 1, visits: 12 }, { day: 2, visits: 18 }] }

Effect.runFork(Layer.launch(BrowserHost.mount(VisitsChart, props, document.getElementById("app")!)))
```

In a view, render it like any other component: `VisitsChart(h, { props })`.

If you mount the same chart as several separate roots, give each `BrowserHost.mount` its own `key` option, as in `{ key: "north" }`. Without one, the roots repeat element IDs. Charts inside one root need no such key.

`options` runs once for each change of props, compared by the Schema's equivalence. Marks, scales, focus, themes, and motion all belong to the TanStack definition, and this package does not wrap them.

## Emit events and draw the tooltip

`onSelect` maps a clicked or keyboard-activated point to one of your events. `renderTooltipBody` draws the content of the definition's tooltip.

```ts
import { Chart } from "@gaganref/tanstack-charts-effect"
import { defineChart, lineY } from "@tanstack/charts"
import { scaleLinear } from "@tanstack/charts/scales/linear"
import { tooltip } from "@tanstack/charts/tooltip"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"

const RevenueEvent = UiSchema.TaggedEnum({
  OpenedDay: { day: Schema.Number },
})

export const RevenueChart = Chart.make({
  name: "RevenueChart",
  props: Schema.Struct({
    locale: Schema.String,
    rows: Schema.Array(Schema.Struct({ day: Schema.Number, revenue: Schema.Number })),
  }),
  events: RevenueEvent,
  options: ({ locale, rows }) => ({
    ariaLabel: "Revenue by day",
    definition: defineChart({
      marks: [lineY(rows, { x: "day", y: "revenue", points: true })],
      scales: { x: { scale: scaleLinear }, y: { scale: scaleLinear } },
      tooltip: { use: tooltip, format: (point) => point.yValue.toLocaleString(locale) },
    }),
  }),
  renderTooltipBody: (h, tip) =>
    h.div(
      h.strong(tip.primaryPoint?.yValue.toLocaleString(tip.props.locale) ?? ""),
      tip.pinned && tip.primaryPoint &&
        h.button.on("click", tip.emit(RevenueEvent.OpenedDay({ day: tip.primaryPoint.datum.day }))).children("Open"),
      tip.pinned && h.button.on("click", tip.dismiss).children("Close")
    ),
})
```

`tip` has these fields:

| Field | Value |
| --- | --- |
| `primaryPoint` | The focused point. Use it for actions. |
| `points` | Every point in the tooltip, in display order. |
| `content` | The text or rows that TanStack formatted. Screen readers get this as the tooltip's label. |
| `props` | The chart's latest props. |
| `pinned` | Whether the tooltip is pinned. Controls work only while it is. |
| `emit(event)` | A message that emits one of the chart's events. |
| `dismiss` | A message that closes the tooltip and returns focus to the chart. |

A click, Enter, or Space pins the tooltip. Tab then moves into it, and Escape closes it.

If `renderTooltipBody` throws, the tooltip shows `content` as text. The next change of point, data, or props tries your function again. This package has no text of its own to translate.

For grouped tooltips, give each mark a `z` value. TanStack keeps one point for each group.

Write `options` before `onSelect` and `renderTooltipBody`. TypeScript infers in that order, and both take their point type from `options`.

## Link the charts of one dashboard

`setup` is an Effect that runs once for each mounted chart. `options` receives its result as the second argument. Provide the cursor with `{ local: true }`, so that each dashboard gets its own.

```ts
import { Chart } from "@gaganref/tanstack-charts-effect"
import { defineChart, lineY, type ChartCursorController } from "@tanstack/charts"
import { createChartCursor, cursorHost } from "@tanstack/charts/cursor"
import { scaleLinear } from "@tanstack/charts/scales/linear"
import { tooltip } from "@tanstack/charts/tooltip"
import { Context, Effect, Layer, Schema } from "effect"
import { Component } from "effect/ui"
import { Html } from "effect/ui/html"

class DashboardCursor extends Context.Service<DashboardCursor, ChartCursorController<number, number>>()(
  "app/DashboardCursor"
) {
  static readonly layer = Layer.effect(DashboardCursor, Effect.sync(() => createChartCursor<number, number>()))
}

const Rows = Schema.Array(Schema.Struct({ day: Schema.Number, value: Schema.Number }))

const TrendChart = Chart.make({
  name: "TrendChart",
  props: Schema.Struct({ label: Schema.String, rows: Rows }),
  setup: DashboardCursor,
  options: ({ label, rows }, cursor) => ({
    ariaLabel: label,
    definition: defineChart({
      marks: [lineY(rows, { x: "day", y: "value" })],
      scales: { x: { scale: scaleLinear }, y: { scale: scaleLinear } },
      cursor: { use: cursorHost, controller: cursor, mode: "focus", match: "x" },
      tooltip,
    }),
  }),
})

export const Dashboard = Html.component({
  name: "Dashboard",
  props: Schema.Struct({ visits: Rows, orders: Rows }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: () => null,
  view: (h) =>
    h.div(
      TrendChart(h, { key: "visits", props: { label: "Visits", rows: h.props.visits } }),
      TrendChart(h, { key: "orders", props: { label: "Orders", rows: h.props.orders } })
    ),
}).pipe(Component.provide(DashboardCursor.layer, { local: true }))
```

`setup` can acquire a resource with `Effect.acquireRelease`. The resource is released when the chart is removed.

Write a mapped `setup` with `pipe`, as in `Service.pipe(Effect.map(f))`. With `Effect.map(Service, f)`, TypeScript infers the result as `unknown`.

## Choose a renderer and a size

Charts are SVG by default. For a chart with thousands of marks, pass `renderer: canvasChartRenderer` from `@tanstack/charts/canvas` to `Chart.make`. To keep SVG axes, set `renderer: canvasChartRenderer` on the dense mark instead.

If you write your own renderer, type it for exactly the chart's datum and coordinates, or for any chart as `UniversalChartRenderer`. TypeScript rejects one written for other types, or for only some of the datum's fields. A renderer for any chart must return only points it was given, because TypeScript cannot check that.

The chart fills its container's width unless you set `width`. Its height is `height`, then the width divided by `aspectRatio`, then 320 pixels. It does not take its height from the container.

## What happens when a chart throws

An error while a chart mounts, or while it redraws for new props, fails its component. The parent's `fallback` then shows. The chart's listeners, observers, and cursor subscriptions are released, even when the first draw is the one that throws. An error in `setup` or `onSelect` also fails the component.

TanStack does other work later, from browser events. An error there reaches the window's `error` event. The component does not fail, and `fallback` does not show:

- **Pointer and keyboard focus.** This includes your callbacks in the definition, such as the tooltip's `format`. If `format` throws, that tooltip stays hidden and the chart stays mounted.
- **Redraws after a resize or a font load.** The last drawing stays until the props change or the chart is removed.

`renderTooltipBody` is the exception. Its errors stay inside the tooltip, as described above.

A custom renderer must release what it acquired if its own `mount` or `destroy` throws.

## Limitations

- A tooltip body is a separate Effect UI root. It cannot use the parent's slots or bound children, a component inside it cannot require a service, and `reads` cannot reach a provider's `shares` outside the tooltip. Pass what it needs through the chart's props.
- The tooltip uses the browser's top layer. In a browser without popovers it stays inside the chart, where an ancestor with `overflow: hidden` can clip it. Set the tooltip's `portal` to choose another strategy.
- Charts draw in the browser only. Server rendering sends an empty element with no reserved height, and hydration is untested.
- The automated tests run in jsdom, which has no layout. Touch and screen readers are untested.

## Develop

```bash
pnpm install --frozen-lockfile
pnpm check
```

`pnpm check` runs these commands:

- `pnpm typecheck` checks the source, tests, and examples. `test/types.ts` holds the cases that must not compile.
- `pnpm test` runs the DOM tests.
- `pnpm test:package` packs the package, installs the tarball in a scratch app, and there runs the tests and typechecks the examples in this file. To test another Effect version, run `pnpm test:package 4.2.1`.
- `pnpm examples:build` builds the browser examples.

To use the examples in a browser, run `pnpm examples` and open the URL that it prints. Add `?no-popover` to the URL to see a browser without popovers.

## License

Apache-2.0
