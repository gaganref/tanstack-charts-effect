import { Chart } from "@gaganref/tanstack-charts-effect"
import { defineChart, lineY } from "@tanstack/charts"
import { scaleLinear } from "@tanstack/charts/scales/linear"
import { scalePoint } from "@tanstack/charts/scales/point"
import { tooltip } from "@tanstack/charts/tooltip"
import { portal } from "@tanstack/charts/tooltip/portal"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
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
    setProps({ ...props, rows: [rows[1]!] })
    await vi.waitFor(() => expect(document.querySelector("[data-card]")).toBeNull())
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
