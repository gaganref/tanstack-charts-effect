/**
 * Effect UI components that draw a TanStack chart.
 */
import type {
  ChartFocusState,
  ChartPoint,
  ChartRenderer,
  ChartRendererHostOptions,
  ChartScene,
  ChartSurfaceRenderOptions,
  ChartValue,
  DomChartDefinition,
  RenderChartOptions,
} from "@tanstack/charts"
import { svgChartRenderer } from "@tanstack/charts/svg/renderer"
import { Cause, Effect, Queue, Schema, type Scope, Stream } from "effect"
import { Component, Mount, View } from "effect/ui"
import { Html } from "effect/ui/html"
import { openHost, sizeNode } from "./internal/host.js"
import * as TooltipBody from "./internal/tooltipBody.js"
import { makeTooltipPlacer } from "./internal/tooltipPlacement.js"

/** What a tooltip body sends when a control in it is used. */
export type TooltipMessage<E> = TooltipBody.BodyMessage<E>

/** What `renderTooltipBody` is given to draw. */
export type Tooltip<D, X extends ChartValue, Y extends ChartValue, E, P> = TooltipBody.Tip<D, X, Y, E, P>

/** Draws a tooltip body with Effect UI. */
export type RenderTooltipBody<D, X extends ChartValue, Y extends ChartValue, E, P> = TooltipBody.RenderBody<D, X, Y, E, P>

type NativeOption = "ariaDescription" | "aspectRatio" | "className" | "height" | "measureText" | "tabIndex" | "width"

/**
 * What a chart's `options` returns: a TanStack definition, an accessible
 * label, and TanStack's sizing and text options. The component owns the
 * host's other options.
 *
 * Width defaults to the container's. Height is `height`, then `aspectRatio`,
 * then 320 pixels.
 */
export type Options<D, X extends ChartValue, Y extends ChartValue> =
  & Pick<ChartRendererHostOptions<D, X, Y>, NativeOption>
  & {
    readonly definition: DomChartDefinition<D, X, Y>
    readonly ariaLabel: string
  }
  & {
    readonly [K in Exclude<keyof ChartRendererHostOptions, NativeOption | "definition" | "ariaLabel">]?: never
  }

/** Any fields record whose values the chart can compare between renders. */
export type Fields = Record<string, Schema.ConstraintCodec<unknown, unknown>>

/**
 * A TanStack renderer that can draw a chart of these types.
 *
 * TanStack's `ChartRenderer` also returns points, so it only matches a chart
 * of exactly its own types. Checking what a renderer is given accepts one
 * written for any chart, such as TanStack's SVG and Canvas renderers.
 */
export type Renderer<D, X extends ChartValue, Y extends ChartValue> = ChartRenderer<any, any, any> & {
  readonly prerender: (scene: ChartScene<D, X, Y>, options: RenderChartOptions) => string
  readonly mount: (...args: Parameters<ChartRenderer["mount"]>) => {
    readonly render: (scene: ChartScene<D, X, Y>, options: ChartSurfaceRenderOptions) => void
    readonly paintFocus: (focus: ChartFocusState<D, X, Y> | null) => unknown
  }
}

/** The parts of a chart's configuration that do not depend on `setup`. */
export type Config<
  Name extends string,
  F extends Fields,
  D,
  X extends ChartValue,
  Y extends ChartValue,
  E,
> =
  & {
    readonly name: Name
    readonly props: Schema.Struct<F>
    readonly renderer?: Renderer<D, X, Y>
    readonly renderTooltipBody?: RenderTooltipBody<
      NoInfer<D>,
      NoInfer<X>,
      NoInfer<Y>,
      NoInfer<E>,
      Schema.Struct<F>["Type"]
    >
  }
  & (
    | {
      readonly events: Schema.Codec<E, unknown>
      readonly onSelect?: (
        point: ChartPoint<NoInfer<D>, NoInfer<X>, NoInfer<Y>> | null
      ) => NoInfer<E> | undefined
    }
    | { readonly events?: never; readonly onSelect?: never }
  )

/** The component `make` returns. */
export type Chart<Name extends string, F extends Fields, E, R> = Component.Component<
  Name,
  Schema.Struct<F>["Type"],
  null,
  E,
  E,
  R,
  Html.Elements
>

/**
 * Makes an Effect UI component that draws a TanStack chart.
 *
 * - `props`: a `Schema.Struct`. The chart redraws when its props change by
 *   the Schema's equivalence.
 * - `setup`: an Effect run once per mounted chart. `options` receives its
 *   result, and the component requires its services. Its Scope closes when the
 *   chart is removed.
 * - `options`: turns props into a chart. It runs on every redraw, so keep it
 *   pure.
 * - `renderer`: a TanStack renderer that can draw the chart. SVG by default.
 * - `events` and `onSelect`: the events the component emits, and the event
 *   for a clicked or keyboard-activated point. A click on empty space passes
 *   `null`. Return `undefined` to emit nothing.
 * - `renderTooltipBody`: draws the content of the definition's tooltip with
 *   Effect UI.
 *
 * TypeScript infers these in order, so write `options` before `onSelect` and
 * `renderTooltipBody`, which take their point type from it. Write a mapped
 * `setup` with `pipe`: inferring through `Effect.map(Service, f)` leaves the
 * result `unknown`.
 */
export function make<
  const Name extends string,
  const F extends Fields,
  S,
  R,
  D,
  X extends ChartValue,
  Y extends ChartValue,
  E = never,
>(
  config: Config<Name, F, D, X, Y, E> & {
    readonly setup: Effect.Effect<S, never, R>
    readonly options: (props: Schema.Struct<F>["Type"], service: S) => Options<D, X, Y>
  }
): Chart<Name, F, E, Exclude<R, Scope.Scope>>
export function make<
  const Name extends string,
  const F extends Fields,
  D,
  X extends ChartValue,
  Y extends ChartValue,
  E = never,
>(
  config: Config<Name, F, D, X, Y, E> & {
    readonly setup?: never
    readonly options: (props: Schema.Struct<F>["Type"]) => Options<D, X, Y>
  }
): Chart<Name, F, E, never>
export function make<
  const Name extends string,
  const F extends Fields,
  S,
  R,
  D,
  X extends ChartValue,
  Y extends ChartValue,
  E,
>(
  config: Config<Name, F, D, X, Y, E> & {
    readonly setup?: Effect.Effect<S, never, R>
    readonly options: (props: Schema.Struct<F>["Type"], service: S) => Options<D, X, Y>
  }
): Chart<Name, F, E, Exclude<R, Scope.Scope>> {
  const events = config.events ?? Schema.Never
  const renderer = config.renderer ?? svgChartRenderer

  const DrawChart = Mount.makeStream(
    `${config.name}.DrawChart`,
    { args: config.props },
    (node: HTMLDivElement, initial, changes) =>
      Stream.callback<E, never, R>(Effect.fnUntraced(function*(queue) {
        // The overloads give `options` a second parameter only with `setup`.
        const service = config.setup ? yield* config.setup : (undefined as S)

        const body = config.renderTooltipBody && (yield* TooltipBody.openBody({
          name: config.name,
          node,
          events,
          render: config.renderTooltipBody,
          props: initial,
          onEvent: (event) => Queue.offerUnsafe(queue, event),
        }))
        const placeTooltip = makeTooltipPlacer<D, X, Y>()
        const host = yield* openHost<D, X, Y>(node)

        const onSelect = (point: ChartPoint<D, X, Y> | null) => {
          try {
            const event = config.onSelect?.(point)
            if (event !== undefined) Queue.offerUnsafe(queue, event)
          } catch (defect) {
            Queue.failCauseUnsafe(queue, Cause.die(defect))
          }
        }

        yield* Stream.runForEach(changes, (props) =>
          Effect.sync(() => {
            const next = config.options(props, service)
            sizeNode(node, next)
            body?.setProps(props)
            host.update({
              ...next,
              definition: body ? placeTooltip(next.definition) : next.definition,
              renderer,
              idPrefix: node.id,
              onSelect,
              ...(body && { onTooltipBodyChange: body.setTarget }),
            })
          }))
      }))
  )

  return Html.component({
    name: config.name,
    props: config.props,
    model: Schema.Null,
    message: events,
    events,
  }).make<null, Component.Step<null, E, E, never, {}>, never, View.Content<E, Exclude<R, Scope.Scope>>>({
    init: () => null,
    update: ($, event) => $.emit(event),
    view: (h) => h.div.attr("id", h.id("chart")).onMount(DrawChart(h.props)),
  })
}
