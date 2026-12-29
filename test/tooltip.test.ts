import { Chart } from "@gaganref/tanstack-charts-effect"
import { defineChart, lineY } from "@tanstack/charts"
import { scaleLinear } from "@tanstack/charts/scales/linear"
import { scalePoint } from "@tanstack/charts/scales/point"
import { createChartCursor, cursorHost } from "@tanstack/charts/cursor"
import { tooltip } from "@tanstack/charts/tooltip"
import { portal } from "@tanstack/charts/tooltip/portal"
import { Effect, Schema } from "effect"
import { Component, Mount, UiSchema } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { expectReleased, find, press, settle, withMounted } from "./harness.js"

const rows = [
  { month: "Jan", net: 10, gross: 80 },
  { month: "Feb", net: 20, gross: 90 },
]
const Props = Schema.Struct({
  rows: Schema.Array(Schema.Struct({ month: Schema.String, net: Schema.Number, gross: Schema.Number })),
  currency: Schema.String,
  failing: Schema.Boolean,
})
const props = { rows, currency: "USD", failing: false }
const Events = UiSchema.TaggedEnum({ Opened: { month: Schema.String, series: Schema.String } })
const scales = { x: { scale: () => scalePoint<string>().padding(0.4) }, y: { scale: scaleLinear } }

const Counter = Html.component({
  name: "Counter",
  model: Schema.Int,
  message: UiSchema.TaggedEnum({ Clicked: {} }),
}).make({
  init: () => 0,
  update: { Clicked: ($) => $.model + 1 },
  view: (h, count) => h.button.attr("data-counter", "").on("click", { _tag: "Clicked" }).children(`Count ${count}`),
})

const salesChart = (options: { readonly portal?: typeof portal } = {}) =>
  Chart.make({
    name: "Sales",
    props: Props,
    events: Events,
    options: ({ rows, currency }) => ({
      ariaLabel: "Sales",
      height: 220,
      definition: defineChart({
        marks: (["net", "gross"] as const).map((series) =>
          lineY(rows, { id: series, key: "month", z: () => series, x: "month", y: series, points: true })
        ),
        scales,
        focus: "group-x",
        tooltip: {
          use: tooltip,
          sort: (a, b) => b.markId.localeCompare(a.markId),
          formatGroup: (points) => points.map((point) => `${point.markId} ${currency} ${point.yValue}`).join(", "),
          ...options,
        },
      }),
    }),
    renderTooltipBody: (h, tip) => {
      if (tip.props.failing) throw new Error("body")
      const point = tip.primaryPoint!
      return h.div.attr("data-card", point.datum.month).children(
        h.strong(point.markId),
        tip.points.map((row) => h.p.key(row.markId).children(`${row.markId} ${tip.props.currency} ${row.yValue}`)),
        tip.pinned && h.button.attr("data-open", "")
          .on("click", tip.emit(Events.Opened({ month: point.datum.month, series: point.markId })))
          .children("Open"),
        tip.pinned && h.button.attr("data-close", "").on("click", tip.dismiss).children("Close"),
        tip.pinned && Counter(h, { key: point.datum.month })
      )
    },
  })

const observer = globalThis.MutationObserver
const shell = () => document.querySelector<HTMLElement>(".ts-chart-tooltip")!
const text = (selector: string) => [...document.querySelectorAll(selector)].map((node) => node.textContent)

const pin = async (section: HTMLElement, key = "Home") => {
  const svg = await find<SVGSVGElement>(section, "svg")
  svg.focus()
  press(svg, key)
  await find(document, "[data-card]")
  press(svg, "Enter")
  await find(document, "[data-open]")
  return svg
}

test("the body follows keyboard focus, with the focused point apart from the ordered group", async () => {
  await withMounted(salesChart(), props, async ({ section, events }) => {
    const svg = await find<SVGSVGElement>(section, "svg")
    svg.focus()
    press(svg, "Home")
    const card = await find(document, "[data-card=Jan]")
    expect(text("[data-card] strong")).toEqual(["gross"])
    expect(text("[data-card] p")).toEqual(["net USD 10", "gross USD 80"])
    expect(shell().getAttribute("aria-label")).toBe("net USD 10, gross USD 80")
    expect(shell().getAttribute("role")).toBe("status")
    expect(card.closest("[inert]")).not.toBeNull()

    press(svg, "ArrowRight")
    await vi.waitFor(() => expect(card.dataset.card).toBe("Feb"))
    expect(card.isConnected).toBe(true)
    expect(events).toEqual([])
  })
  expectReleased()
})

test("a pinned body emits events without the chart taking its keys", async () => {
  await withMounted(salesChart(), props, async ({ section, events }) => {
    await pin(section)
    expect(shell().getAttribute("role")).toBe("dialog")
    const open = await find(document, "[data-open]")
    expect(open.closest("[inert]")).toBeNull()
    open.focus()
    for (const key of ["Enter", " ", "ArrowRight", "End"]) {
      // `false` would mean the chart called `preventDefault`.
      expect(press(open, key)).toBe(true)
    }
    await settle()
    expect(document.querySelector("[data-card=Jan]")).not.toBeNull()
    open.click()
    await vi.waitFor(() => expect(events).toEqual([{ _tag: "Opened", month: "Jan", series: "gross" }]))
  })
})

test("focus and local state survive new, reordered data", async () => {
  await withMounted(salesChart(), props, async ({ section, setProps }) => {
    await pin(section)
    const counter = await find(document, "[data-counter]")
    counter.focus()
    counter.click()
    await vi.waitFor(() => expect(counter.textContent).toBe("Count 1"))
    setProps({ ...props, currency: "EUR", rows: [rows[1]!, { ...rows[0]!, gross: 85 }] })
    await vi.waitFor(() => expect(text("[data-card] p")).toEqual(["net EUR 10", "gross EUR 85"]))
    expect(shell().getAttribute("aria-label")).toBe("net EUR 10, gross EUR 85")
    expect(document.activeElement).toBe(counter)
    expect(counter.textContent).toBe("Count 1")
  })
})

test.each(["Escape", "Close"])("%s dismisses a pinned body and returns focus to the chart", async (way) => {
  await withMounted(salesChart(), props, async ({ section }) => {
    const svg = await pin(section)
    const close = await find(document, "[data-close]")
    close.focus()
    if (way === "Escape") press(close, "Escape")
    else close.click()
    await vi.waitFor(() => expect(document.querySelector("[data-card]")).toBeNull())
    expect(document.activeElement).toBe(svg)
    expect(shell().hidden).toBe(true)
  })
})

test("removing the focused point's data removes the body", async () => {
  await withMounted(salesChart(), props, async ({ section, setProps }) => {
    await pin(section)
    ;(await find(document, "[data-open]")).focus()
    setProps({ ...props, rows: [rows[1]!] })
    await vi.waitFor(() => expect(document.querySelector("[data-card]")).toBeNull())
    await settle()
    expect(shell().contains(document.activeElement)).toBe(false)
  })
})

test("a pinned body leaves nothing behind on teardown", async () => {
  await withMounted(salesChart(), props, async ({ section }) => {
    await pin(section)
  })
  expect(document.querySelector("[data-card], .ts-chart-tooltip")).toBeNull()
  expectReleased()
})

test("the body sees new props without a redraw when the definition is unchanged", async () => {
  let reads = 0
  const net = (row: typeof rows[number]) => {
    reads++
    return row.net
  }
  const definition = defineChart({
    marks: [lineY(rows, { x: "month", y: net, points: true })],
    scales,
    tooltip,
  })
  const Stable = Chart.make({
    name: "Stable",
    props: Props,
    options: () => ({ ariaLabel: "Stable", definition }),
    renderTooltipBody: (h, tip) => h.p.attr("data-card", "").children(`${tip.props.currency} ${tip.primaryPoint?.yValue}`),
  })
  await withMounted(Stable, props, async ({ section, setProps }) => {
    const svg = await find<SVGSVGElement>(section, "svg")
    svg.focus()
    await find(document, "[data-card]")
    const readsBefore = reads
    setProps({ ...props, currency: "EUR" })
    await vi.waitFor(() => expect(text("[data-card]")).toEqual(["EUR 10"]))
    expect(reads).toBe(readsBefore)
  })
})

test("a failing body shows the formatted summary, and the next update tries again", async () => {
  await withMounted(salesChart(), props, async ({ section, events, setProps }) => {
    const svg = await pin(section)
    ;(await find(document, "[data-open]")).focus()

    setProps({ ...props, failing: true })
    await vi.waitFor(() => expect(shell().textContent).toBe("net USD 10, gross USD 80"))
    expect(section.querySelector("[data-failed]")).toBeNull()
    expect(shell().contains(document.activeElement)).toBe(true)

    setProps(props)
    const open = await find(document, "[data-open]")
    open.click()
    await vi.waitFor(() => expect(events).toHaveLength(1))

    setProps({ ...props, failing: true })
    await vi.waitFor(() => expect(document.querySelector("[data-card]")).toBeNull())
    press(document.activeElement!, "Escape")
    expect(shell().hidden).toBe(true)
    expect(document.activeElement).toBe(svg)
  })
  expectReleased()
})

test("a failure that is reported late does not hide the next point's healthy body", async () => {
  let failures = 0
  const FirstFails = Chart.make({
    name: "FirstFails",
    props: Props,
    options: ({ rows }) => ({
      ariaLabel: "First fails",
      definition: defineChart({ marks: [lineY(rows, { x: "month", y: "net", points: true })], scales, tooltip }),
    }),
    renderTooltipBody: (h, tip) => {
      const { month } = tip.primaryPoint!.datum
      if (month === "Jan") {
        failures++
        throw new Error("body")
      }
      return h.p.attr("data-good", "").children(month)
    },
  })
  await withMounted(FirstFails, props, async ({ section }) => {
    const svg = await find<SVGSVGElement>(section, "svg")
    svg.focus()
    press(svg, "Home")
    // The body has failed, and its parent has not been told yet.
    await Promise.resolve()
    press(svg, "ArrowRight")
    await settle()
    expect(text("[data-good]")).toEqual(["Feb"])

    failures = 0
    press(svg, "Home")
    await settle()
    expect(text("[data-good]")).toEqual([])
    expect(shell().textContent).toContain("Jan")
    expect(failures).toBe(1)
  })
})

// Pinning through a cursor keeps the tooltip open while focus is elsewhere.
const pinnedChart = (controller = createChartCursor<string, number>()) =>
  Chart.make({
    name: "Pinned",
    props: Props,
    options: ({ rows }) => ({
      ariaLabel: "Pinned",
      definition: defineChart({
        marks: [lineY(rows, { x: "month", y: "net", points: true })],
        scales,
        cursor: { use: cursorHost, controller, mode: "focus", match: "x", pin: true },
        tooltip,
      }),
    }),
    renderTooltipBody: (h, tip) =>
      h.div.attr("data-card", tip.props.currency).children(
        tip.pinned && !tip.props.failing && h.button.key("inner").attr("data-inner", "").children("Inner"),
        tip.pinned && h.button.key("other").attr("data-other", "").children("Other")
      ),
  })

const pinInner = async (root: ParentNode) => {
  const svg = await find<SVGSVGElement>(root, "svg")
  svg.focus()
  press(svg, "Home")
  press(svg, "Enter")
  const inner = await find(root, "[data-inner]")
  inner.focus()
  return { svg, inner }
}

test.each(["another control", "the page"])("focus that left a pinned body for %s stays out", async (destination) => {
  await withMounted(pinnedChart(), props, async ({ section, setProps }) => {
    const { inner } = await pinInner(section)
    if (destination === "another control") {
      const outside = document.body.appendChild(document.createElement("button"))
      outside.focus()
      outside.blur()
    } else {
      inner.blur()
    }
    setProps({ ...props, failing: true })
    await vi.waitFor(() => expect(inner.isConnected).toBe(false))
    await settle()
    expect(document.activeElement).toBe(document.body)
  })
})

test("focus that moved out and stayed there is not taken back", async () => {
  await withMounted(pinnedChart(), props, async ({ section, setProps }) => {
    const { inner } = await pinInner(section)
    const outside = document.body.appendChild(document.createElement("button"))
    outside.focus()
    setProps({ ...props, failing: true })
    await vi.waitFor(() => expect(inner.isConnected).toBe(false))
    outside.blur()
    setProps({ ...props, currency: "EUR" })
    await find(document, "[data-card=EUR]")
    await settle()
    expect(document.activeElement).toBe(document.body)
  })
})

test.each(["the page", "another control, then the page"])(
  "focus that moves to %s while the control's removal is queued stays out",
  async (destination) => {
    await withMounted(pinnedChart(), props, async ({ section, setProps }) => {
      const { inner } = await pinInner(section)
      const outside = document.body.appendChild(document.createElement("button"))
      setProps({ ...props, failing: true })
      await Promise.resolve()
      if (destination === "the page") inner.blur()
      else {
        outside.focus()
        outside.blur()
      }
      expect(inner.isConnected).toBe(true)
      await vi.waitFor(() => expect(inner.isConnected).toBe(false))
      await settle()
      expect(document.activeElement).toBe(document.body)
    })
  }
)

// Chromium blurs a focused element just before removing it, so `focusout` looks
// the same as when the user leaves. jsdom fires nothing, like other browsers.
const blurBeforeRemoval = () => {
  const { removeChild } = Node.prototype
  const { remove } = Element.prototype
  const blurIn = (removed: Node) => {
    const active = document.activeElement
    if (active instanceof HTMLElement && removed.contains(active)) active.blur()
  }
  vi.spyOn(Node.prototype, "removeChild").mockImplementation(function(this: Node, child) {
    blurIn(child)
    return removeChild.call(this, child) as typeof child
  })
  vi.spyOn(Element.prototype, "remove").mockImplementation(function(this: Element) {
    blurIn(this)
    remove.call(this)
  })
}

test.each([false, true])("removing the focused control keeps focus in the body (blurs first: %s)", async (blurs) => {
  await withMounted(pinnedChart(), props, async ({ section, setProps }) => {
    const { svg, inner } = await pinInner(section)
    if (blurs) blurBeforeRemoval()
    const left = vi.fn()
    inner.addEventListener("focusout", left)
    setProps({ ...props, failing: true })
    await vi.waitFor(() => expect(inner.isConnected).toBe(false))
    await settle()
    expect(left).toHaveBeenCalledTimes(blurs ? 1 : 0)
    expect(shell().contains(document.activeElement)).toBe(true)
    press(document.activeElement!, "Escape")
    expect(shell().hidden).toBe(true)
    expect(document.activeElement).toBe(svg)
  })
})

test("a body that is unpinned from another chart does not keep focus", async () => {
  const cursor = createChartCursor<string, number>()
  await withMounted(pinnedChart(cursor), props, async ({ section }) => {
    const { inner } = await pinInner(section)
    cursor.setState((state) => state && { ...state, pinned: false })
    await vi.waitFor(() => expect(inner.isConnected).toBe(false))
    await settle()
    expect(shell().hidden).toBe(false)
    expect(shell().contains(document.activeElement)).toBe(false)
  })
})

test("a tooltip does not take focus when a focused control elsewhere is removed", async () => {
  await withMounted(pinnedChart(), props, async ({ section, setProps }) => {
    await pinInner(section)
    const outside = document.body.appendChild(document.createElement("button"))
    outside.focus()
    // Removed while the body redraws, as when one update changes both.
    const { removeChild } = Node.prototype
    vi.spyOn(Node.prototype, "removeChild").mockImplementation(function(this: Node, child) {
      outside.remove()
      return removeChild.call(this, child) as typeof child
    })
    setProps({ ...props, failing: true })
    await vi.waitFor(() => expect(outside.isConnected).toBe(false))
    await settle()
    expect(document.activeElement).toBe(document.body)
  })
})

const TakeFocus = Mount.make("TakeFocus", {}, (node: HTMLElement) =>
  Effect.sync(() => {
    node.focus()
    return Component.noop
  }))

test.each([
  ["moves to the body", "body"],
  ["stays out after leaving", "page"],
  ["stays on a replacement that takes it", "replacement"],
])("when a component in the body removes its own control, focus %s", async (_, expected) => {
  const Steps = Html.component({
    name: "Steps",
    model: Schema.Boolean,
    message: UiSchema.TaggedEnum({ Clicked: {} }),
  }).make({
    init: () => false,
    update: { Clicked: () => true },
    view: (h, done) =>
      done
        ? expected === "replacement"
          ? h.button.key("done").attr("data-done", "").onMount(TakeFocus({})).children("Done")
          : h.p.attr("data-done", "").children("Done")
        : h.button.key("next").attr("data-next", "").on("click", { _tag: "Clicked" }).children("Next"),
  })
  const WithSteps = Chart.make({
    name: "WithSteps",
    props: Props,
    options: ({ rows }) => ({
      ariaLabel: "With steps",
      definition: defineChart({ marks: [lineY(rows, { x: "month", y: "net", points: true })], scales, tooltip }),
    }),
    renderTooltipBody: (h, tip) => (tip.pinned ? Steps(h, {}) : h.text("")),
  })
  blurBeforeRemoval()
  await withMounted(WithSteps, props, async ({ section }) => {
    const svg = await find<SVGSVGElement>(section, "svg")
    svg.focus()
    press(svg, "Home")
    press(svg, "Enter")
    const next = await find(document, "[data-next]")
    next.focus()
    next.click()
    if (expected === "page") next.blur()
    const done = await find(document, "[data-done]")
    await settle()
    const { activeElement } = document
    if (expected === "page") expect(activeElement).toBe(document.body)
    else if (expected === "replacement") expect(activeElement).toBe(done)
    else expect(activeElement).toBe(done.closest("[tabindex='-1']"))
  })
})

// A widget changes its own DOM, so Effect UI does not redraw for it. With
// `redraws`, the same click also queues a redraw of the component around it.
const pinWidget = async (section: HTMLElement) => {
  const svg = await find<SVGSVGElement>(section, "svg")
  svg.focus()
  press(svg, "Home")
  press(svg, "Enter")
  const control = await find<HTMLButtonElement>(document, "[data-control]")
  control.focus()
  return { svg, control }
}
const widgetChart = (redraws: boolean) => {
  const Widget = Mount.make("Widget", {}, (node: HTMLElement) =>
    Effect.sync(() => {
      const control = node.ownerDocument.createElement("button")
      control.setAttribute("data-control", "")
      node.append(control)
      return Component.noop
    }))
  const Around = Html.component({
    name: "Around",
    model: Schema.Int,
    message: UiSchema.TaggedEnum({ Clicked: {} }),
  }).make({
    init: () => 0,
    update: { Clicked: ($) => $.model + 1 },
    view: (h, clicks) => {
      const widget = h.div.onMount(Widget({}))
      return h.div.attr("data-clicks", String(clicks)).children(
        redraws ? widget.on("click", { _tag: "Clicked" }) : widget
      )
    },
  })
  return Chart.make({
    name: "WithWidget",
    props: Props,
    options: ({ rows }) => ({
      ariaLabel: "With widget",
      definition: defineChart({ marks: [lineY(rows, { x: "month", y: "net", points: true })], scales, tooltip }),
    }),
    renderTooltipBody: (h, tip) => (tip.pinned ? Around(h, {}) : h.text("")),
  })
}

test.each([
  { redraws: false, blurs: false },
  { redraws: false, blurs: true },
  { redraws: true, blurs: false },
  { redraws: true, blurs: true },
])("a widget that removes its focused control keeps focus in the body (%o)", async ({ redraws, blurs }) => {
  if (blurs) blurBeforeRemoval()
  await withMounted(widgetChart(redraws), props, async ({ section }) => {
    const { svg, control } = await pinWidget(section)
    control.addEventListener("click", () => control.remove())
    control.click()
    await settle()
    expect(control.isConnected).toBe(false)
    expect(document.querySelector(`[data-clicks="${redraws ? 1 : 0}"]`)).not.toBeNull()
    expect(shell().contains(document.activeElement)).toBe(true)
    press(document.activeElement!, "Escape")
    expect(shell().hidden).toBe(true)
    expect(document.activeElement).toBe(svg)
  })
})

test.each([
  ["the page", false],
  ["another control", false],
  ["another control, then the page", false],
  ["another control, then the page", true],
])("focus that left a widget for %s stays out when its control is removed (at once: %s)", async (way, atOnce) => {
  await withMounted(widgetChart(false), props, async ({ section }) => {
    const { control } = await pinWidget(section)
    const outside = document.body.appendChild(document.createElement("button"))
    if (way === "the page") control.blur()
    else outside.focus()
    if (way === "another control, then the page") outside.blur()
    if (!atOnce) await settle()
    control.remove()
    await settle()
    expect(document.activeElement).toBe(way === "another control" ? outside : document.body)
    outside.blur()
    ;(await find(document, "[data-clicks] div")).append(document.createElement("p"))
    await settle()
    expect(document.activeElement).toBe(document.body)
  })
})

test.each(["inside", "outside"])("a control %s the body that takes focus from a removed one keeps it", async (where) => {
  await withMounted(widgetChart(false), props, async ({ section }) => {
    const { control } = await pinWidget(section)
    const replacement = document.createElement("button")
    ;(where === "inside" ? control.parentElement! : document.body).append(replacement)
    control.remove()
    replacement.focus()
    await settle()
    expect(document.activeElement).toBe(replacement)
  })
})

test("a chart in another document recovers focus without this page's DOM globals", async () => {
  const frame = document.body.appendChild(document.createElement("iframe"))
  const other = frame.contentDocument!
  const Pinned = pinnedChart()
  vi.stubGlobal("MutationObserver", undefined)
  try {
    await Effect.runPromise(Effect.scoped(Effect.gen(function*() {
      const root = yield* BrowserHost.mountEffect(Pinned, props, other.body, { key: "frame", head: false })
      yield* Effect.promise(async () => {
        // `vi.waitFor` observes the page, so it is not usable here.
        await settle()
        const svg = other.querySelector<SVGSVGElement>("svg")!
        svg.focus()
        press(svg, "Home")
        press(svg, "Enter")
        await settle()
        other.querySelector<HTMLElement>("[data-inner]")!.focus()
        root.setProps({ ...props, failing: true })
        await settle()
        expect(other.querySelector("[data-inner]")).toBeNull()
        expect(other.querySelector(".ts-chart-tooltip")!.contains(other.activeElement)).toBe(true)
      })
    })))
  } finally {
    vi.stubGlobal("MutationObserver", observer)
  }
})

test("Escape goes to a control that handles it, and otherwise closes the tooltip", async () => {
  const Menu = Html.component({
    name: "Menu",
    model: Schema.Boolean,
    message: UiSchema.TaggedEnum({ PressedEscape: {} }),
  }).make({
    init: () => true,
    update: { PressedEscape: () => false },
    view: (h, open) =>
      open
        ? h.button.attr("data-menu", "open").on("keydown", (event) => event.key === "Escape" ? { _tag: "PressedEscape" } : undefined, {
          preventDefault: true,
        }).children("Menu")
        : h.button.attr("data-menu", "closed").children("Menu"),
  })
  const WithMenu = Chart.make({
    name: "WithMenu",
    props: Props,
    options: ({ rows }) => ({
      ariaLabel: "With menu",
      definition: defineChart({ marks: [lineY(rows, { x: "month", y: "net", points: true })], scales, tooltip }),
    }),
    renderTooltipBody: (h, tip) => (tip.pinned ? Menu(h, {}) : h.text("")),
  })
  await withMounted(WithMenu, props, async ({ section }) => {
    const svg = await find<SVGSVGElement>(section, "svg")
    svg.focus()
    press(svg, "Home")
    press(svg, "Enter")
    const menu = await find(document, "[data-menu=open]")
    menu.focus()
    press(menu, "Escape")
    await settle()
    expect(shell().hidden).toBe(false)
    const closed = await find(document, "[data-menu=closed]")
    closed.focus()
    press(closed, "Escape")
    await vi.waitFor(() => expect(shell().hidden).toBe(true))
    expect(document.activeElement).toBe(svg)
  })
})

test("without renderTooltipBody the tooltip is TanStack's own", async () => {
  const Native = Chart.make({
    name: "Native",
    props: Props,
    options: ({ rows }) => ({
      ariaLabel: "Native",
      definition: defineChart({ marks: [lineY(rows, { x: "month", y: "net", points: true })], scales, tooltip }),
    }),
  })
  await withMounted(Native, props, async ({ section }) => {
    const svg = await find<SVGSVGElement>(section, "svg")
    svg.focus()
    await vi.waitFor(() => expect(shell().textContent).toContain("10"))
    expect(shell().querySelector(".ts-chart-tooltip__body")).toBeNull()
    expect(shell().dataset.tsChartTooltipPortal).toBeUndefined()
  })
})

// jsdom has no popovers, so each case installs the browser behavior it needs.
const popover = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "showPopover")
const installPopover = (showPopover: (() => void) | undefined) =>
  Object.defineProperty(HTMLElement.prototype, "showPopover", { configurable: true, writable: true, value: showPopover })

let measured: string | null = null
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function(this: HTMLElement) {
    measured = this.textContent
    return (this.textContent ?? "").length * 4
  })
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20)
})
afterEach(() => {
  vi.restoreAllMocks()
  if (popover) Object.defineProperty(HTMLElement.prototype, "showPopover", popover)
  else delete (HTMLElement.prototype as Partial<HTMLElement>).showPopover
})

test.each([
  ["missing", undefined],
  ["refused", () => {
    throw new DOMException("denied", "NotAllowedError")
  }],
])("the tooltip stays inside the chart when popovers are %s", async (_, showPopover) => {
  installPopover(showPopover)
  await withMounted(salesChart(), props, async ({ section }) => {
    await pin(section, "End")
    await settle()
    expect(measured).toBe(shell().textContent)
    expect(section.contains(shell())).toBe(true)
    expect(shell().hasAttribute("popover")).toBe(false)
    expect(shell().style.position).toBe("absolute")
    const left = parseFloat(shell().style.left)
    expect(left).toBeGreaterThanOrEqual(0)
    expect(left + shell().offsetWidth).toBeLessThanOrEqual(640)
  })
  expectReleased()
})

test("the tooltip uses the top layer, from inside the chart, when popovers work", async () => {
  const showPopover = vi.fn()
  installPopover(showPopover)
  await withMounted(salesChart(), props, async ({ section }) => {
    await pin(section)
    await vi.waitFor(() => expect(showPopover).toHaveBeenCalled())
    expect(section.contains(shell())).toBe(true)
    expect(shell().getAttribute("popover")).toBe("manual")
  })
})

test("a portal chosen in the definition is kept", async () => {
  installPopover(undefined)
  await withMounted(salesChart({ portal }), props, async ({ section }) => {
    await pin(section)
    expect(shell().parentNode).toBe(document.body)
  })
  expect(document.querySelector(".ts-chart-tooltip")).toBeNull()
})
