import type {
  ChartTooltipBodyContext,
  ChartTooltipBodyTarget,
  ChartTooltipContent,
  ChartValue,
} from "@tanstack/charts"
import { Effect, Schema } from "effect"
import { Component, Mount, Renderer, UiSchema, View } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"

export type BodyMessage<E> =
  | { readonly _tag: "Dismiss" }
  | { readonly _tag: "Emit"; readonly event: E }

export interface Tip<D, X extends ChartValue, Y extends ChartValue, E, P>
  extends Omit<ChartTooltipBodyContext<D, X, Y>, "dismiss">
{
  /** The chart's latest props. */
  readonly props: P
  /** Closes a pinned tooltip and returns focus to the chart. */
  readonly dismiss: BodyMessage<E>
  /** Emits one of the chart's events from a pinned tooltip. */
  readonly emit: (event: E) => BodyMessage<E>
}

export type RenderBody<D, X extends ChartValue, Y extends ChartValue, E, P> = (
  h: View.WithTags<BodyMessage<E>, {}, Html.Elements>,
  tip: Tip<D, X, Y, E, P>
) => View.Content<BodyMessage<E>, never>

// TanStack handles these on the chart's container, where the tooltip also
// lives. Escape is left out so that the tooltip can still close, unless a
// control in the body has already handled it.
const chartKeys = new Set(["Enter", " ", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"])

const summary = (content: ChartTooltipContent | string): string =>
  typeof content === "string"
    ? content
    : [content.title, ...content.rows.map((row) => `${row.label}: ${row.value}`)].filter(Boolean).join("\n")

/**
 * Renders a tooltip body as an Effect UI root that lives as long as the chart.
 *
 * TanStack gives and takes away a target element. The root keeps one element
 * and moves it into the current target, so focus and local state survive data
 * updates.
 */
export const openBody = <D, X extends ChartValue, Y extends ChartValue, E, P>(options: {
  readonly name: string
  readonly node: HTMLElement
  readonly events: Schema.Codec<E, unknown>
  readonly render: RenderBody<D, X, Y, E, P>
  readonly props: P
  readonly onEvent: (event: E) => void
}) =>
  Effect.gen(function*() {
    let props = options.props
    let target: ChartTooltipBodyTarget<D, X, Y> | null = null
    let revision = 0

    const element = options.node.ownerDocument.createElement("div")
    element.tabIndex = -1
    element.addEventListener("keydown", (event) => {
      const handled = event.key === "Escape" && event.defaultPrevented
      if (handled || chartKeys.has(event.key)) event.stopPropagation()
    })

    // Removing the focused control drops focus to the document, where Escape
    // no longer reaches the tooltip. Afterwards that looks the same as focus
    // that left on its own, so read who has focus just before the change.
    const { ownerDocument } = element
    let focused: Element | null = null
    const KeepFocus = Mount.make(`${options.name}Tooltip.KeepFocus`, {}, () =>
      Renderer.onFlush({
        before: () => {
          const { activeElement } = ownerDocument
          focused = element.contains(activeElement) ? activeElement : null
        },
        after: () => {
          const removed = focused !== null && !element.contains(focused)
          if (removed && target?.pinned && ownerDocument.activeElement === ownerDocument.body) {
            element.focus({ preventScroll: true })
          }
        },
      }).pipe(Effect.as(Component.noop)))

    const Message = UiSchema.TaggedEnum({ Dismiss: {}, Emit: { event: options.events } })
    const Body = Html.component({
      name: `${options.name}TooltipBody`,
      props: Schema.Int,
      model: Schema.Null,
      message: Message,
      events: Message,
    }).make({
      init: () => null,
      update: ($, message) => $.emit(message),
      view: (h) => {
        if (target === null) return h.text("")
        const { dismiss: _, element: __, ...context } = target
        return options.render(h, {
          ...context,
          props,
          dismiss: Message.Dismiss(),
          emit: (event) => Message.Emit({ event }),
        })
      },
    })

    // The model is the last revision whose body failed. That revision shows
    // the formatted summary, and any later one mounts a fresh body. A failure
    // can arrive after the next revision, so it names its own.
    const BoundaryMessage = UiSchema.TaggedEnum({ Forwarded: { message: Message }, Failed: { revision: Schema.Int } })
    const Boundary = Html.component({
      name: `${options.name}Tooltip`,
      props: Schema.Int,
      model: Schema.Int,
      message: BoundaryMessage,
      events: Message,
    }).make({
      init: () => -1,
      update: {
        Forwarded: ($, { message }) => $.emit(message),
        Failed: (_, { revision }) => revision,
      },
      view: (h, failed) => {
        const root = h.div.onMount(KeepFocus({}))
        if (target === null) return root
        if (failed === h.props) return root.children(summary(target.content))
        return root.children(Body(h, {
          key: String(failed),
          props: h.props,
          onEmit: (message) => BoundaryMessage.Forwarded({ message }),
          onFailure: () => BoundaryMessage.Failed({ revision: h.props }),
        }))
      },
    })

    yield* Effect.addFinalizer(() => Effect.sync(() => element.remove()))

    const root = yield* BrowserHost.mountEffect(Boundary, revision, element, {
      key: options.node.id,
      head: false,
      onEmit: (message) => {
        if (!target?.pinned) return
        if (message._tag === "Dismiss") target.dismiss()
        else options.onEvent(message.event)
      },
    })
    const refresh = () => root.setProps(++revision)

    return {
      setTarget: (next: ChartTooltipBodyTarget<D, X, Y> | null): void => {
        target = next
        if (next !== null && element.parentNode !== next.element) next.element.append(element)
        refresh()
      },
      setProps: (next: P): void => {
        props = next
        if (target !== null) refresh()
      },
    }
  })
