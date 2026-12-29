import { Effect } from "effect"
import type { Component } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { expect, vi } from "vitest"
import { held } from "./setup.js"

let mounts = 0

/** Mounts `component` in a new section and runs `test` until it settles. */
export const withMounted = <Props, Model, Msg, Events>(
  component: Component.Component<string, Props, Model, Msg, Events, never, Html.Elements>,
  props: Props,
  test: (mounted: {
    readonly section: HTMLElement
    readonly events: ReadonlyArray<Events>
    readonly setProps: (props: Props) => void
  }) => Promise<void>
): Promise<void> => {
  const section = document.body.appendChild(document.createElement("section"))
  const events: Array<Events> = []
  return Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(component, Effect.succeed(props), section, {
      key: String(mounts++),
      head: false,
      onEmit: (event) => events.push(event),
      fallback: (_, h) => h.el("p").attr("data-failed", "").children(h.text("Chart failed")),
    })
    yield* Effect.promise(() => test({ section, events, setProps: root.setProps }))
  })))
}

export const expectReleased = () => {
  expect({ observers: held.observers.size, fonts: held.fontListeners.size, document: held.documentListeners })
    .toEqual({ observers: 0, fonts: 0, document: 0 })
}

export const find = <E extends Element = HTMLElement>(root: ParentNode, selector: string): Promise<E> =>
  vi.waitFor(() => {
    const found = root.querySelector<E>(selector)
    if (found === null) throw new Error(`Nothing matches ${selector} in ${document.body.innerHTML}`)
    return found
  })

export const press = (target: Element, key: string) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))

/** Lets pending renders and mounts run. */
export const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 20))
