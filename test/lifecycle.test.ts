import { Chart } from "@gaganref/tanstack-charts-effect"
import { defineChart, dot, lineY, type ChartRenderer } from "@tanstack/charts"
import { canvasChartRenderer } from "@tanstack/charts/canvas"
import { createChartCursor, cursorHost } from "@tanstack/charts/cursor"
import { scaleLinear } from "@tanstack/charts/scales/linear"
import { svgChartRenderer } from "@tanstack/charts/svg/renderer"
import { Context, Effect, Fiber, Layer, Schema } from "effect"
import { tooltip } from "@tanstack/charts/tooltip"
import { Component, UiSchema } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { expect, test, vi } from "vitest"
import { expectReleased, find, press, settle, withMounted } from "./harness.js"

const rows = [{ x: 0, y: 10 }, { x: 1, y: 20 }]
const Props = Schema.Struct({
  rows: Schema.Array(Schema.Struct({ x: Schema.Number, y: Schema.Number })),
  label: Schema.String,
  failing: Schema.Boolean,
})
const props = { rows, label: "Visits", failing: false }
const linear = { x: { scale: scaleLinear }, y: { scale: scaleLinear } }

const trackedCursor = () => {
  const cursor = createChartCursor<number, number>()
  const subscribers = new Set<object>()
  const { subscribe } = cursor
  cursor.subscribe = (listener) => {
    const token = {}
    subscribers.add(token)
    const release = subscribe(listener)
    return () => {
      subscribers.delete(token)
      release()
    }
  }
  return { cursor, subscribers }
}

const lineChart = (renderer?: ChartRenderer) => {
  const { cursor, subscribers } = trackedCursor()
  const Line = Chart.make({
    name: "Line",
    props: Props,
    ...(renderer && { renderer }),
    options: ({ rows, label, failing }) => ({
      ariaLabel: label,
      height: 220,
      definition: defineChart({
        marks: [
          lineY(rows, {
            x: "x",
            y: (row) => {
              if (failing) throw new Error("accessor")
              return row.y
            },
            points: true,
          }),
        ],
        scales: linear,
        cursor: { use: cursorHost, controller: cursor, mode: "focus", match: "x" },
      }),
    }),
  })
  return { Line, subscribers }
}

test("a chart holds its resources while mounted and releases them on teardown", async () => {
  const { Line, subscribers } = lineChart()
  await withMounted(Line, props, async ({ section }) => {
    const svg = await find<SVGSVGElement>(section, "svg")
    expect(svg.getAttribute("aria-label")).toBe("Visits")
    expect(subscribers.size).toBe(1)
    expect(() => expectReleased()).toThrow()
  })
  expect(subscribers.size).toBe(0)
  expectReleased()
})

test("a first render that throws in an accessor releases everything and shows the fallback", async () => {
  const { Line, subscribers } = lineChart()
  await withMounted(Line, { ...props, failing: true }, async ({ section }) => {
    await find(section, "[data-failed]")
    expect(section.querySelector("svg")).toBeNull()
    expect(subscribers.size).toBe(0)
    expectReleased()
  })
})

test("a first render that throws while painting releases everything", async () => {
  const broken: ChartRenderer = {
    ...svgChartRenderer,
    mount: (container, requestRender) => {
      const surface = svgChartRenderer.mount(container, requestRender)
      return {
        renderer: broken,
        get element() {
          return surface.element
        },
        render: (scene, options) => {
          surface.render(scene, options)
          throw new Error("paint")
        },
        paintFocus: surface.paintFocus,
        destroy: surface.destroy,
      }
    },
  }
  const { Line, subscribers } = lineChart(broken)
  await withMounted(Line, props, async ({ section }) => {
    await find(section, "[data-failed]")
    expect(section.querySelector("svg")).toBeNull()
    expect(subscribers.size).toBe(0)
    expectReleased()
  })
})

test("a later render that throws releases everything", async () => {
  const { Line, subscribers } = lineChart()
  await withMounted(Line, props, async ({ section, setProps }) => {
    await find(section, "svg")
    setProps({ ...props, failing: true })
    await find(section, "[data-failed]")
    expect(subscribers.size).toBe(0)
    expectReleased()
  })
})

test("new props redraw the same surface, and equal props do not redraw", async () => {
  let builds = 0
  const Counted = Chart.make({
    name: "Counted",
    props: Props,
    options: ({ rows, label }) => {
      builds++
      return { ariaLabel: label, definition: defineChart({ marks: [dot(rows, { x: "x", y: "y" })], scales: linear }) }
    },
  })
  await withMounted(Counted, props, async ({ section, setProps }) => {
    const svg = await find(section, "svg")
    expect(builds).toBe(1)
    setProps({ ...props, rows: rows.map((row) => ({ ...row })) })
    await settle()
    expect(builds).toBe(1)
    setProps({ ...props, label: "Visitors" })
    await vi.waitFor(() => expect(svg.getAttribute("aria-label")).toBe("Visitors"))
    expect(section.querySelector("svg")).toBe(svg)
    expect(builds).toBe(2)
  })
})

test("the first render does not animate", async () => {
  const animations: Array<boolean> = []
  const observed: ChartRenderer = {
    ...svgChartRenderer,
    mount: (container, requestRender) => {
      const surface = svgChartRenderer.mount(container, requestRender)
      return Object.create(surface, {
        renderer: { value: observed },
        render: {
          value: (...[scene, options]: Parameters<typeof surface.render>) => {
            animations.push(options.animation !== undefined)
            surface.render(scene, options)
          },
        },
      })
    },
  }
  const Animated = Chart.make({
    name: "Animated",
    props: Props,
    renderer: observed,
    options: ({ rows, label }) => ({
      ariaLabel: label,
      definition: defineChart({ marks: [dot(rows, { x: "x", y: "y" })], scales: linear, svgAnimation: true }),
    }),
  })
  await withMounted(Animated, props, async ({ section, setProps }) => {
    await find(section, "svg")
    setProps({ ...props, rows: [{ x: 0, y: 5 }, { x: 1, y: 9 }] })
    await vi.waitFor(() => expect(animations).toEqual([false, true]))
  })
})

test.each([
  ["fallback height", {}, { width: "100%", height: "320px", aspectRatio: "auto" }],
  ["height over ratio", { height: 200, aspectRatio: 2 }, { width: "100%", height: "200px", aspectRatio: "auto" }],
  ["aspect ratio", { aspectRatio: 2 }, { width: "100%", height: "auto", aspectRatio: "2 / 1" }],
  ["invalid ratio", { aspectRatio: 0 }, { width: "100%", height: "320px", aspectRatio: "auto" }],
  ["fixed box", { width: 300, height: 100 }, { width: "300px", height: "100px", aspectRatio: "auto" }],
])("the host gets a definite size: %s", async (_, size, style) => {
  const Sized = Chart.make({
    name: "Sized",
    props: Props,
    options: ({ rows, label }) => ({
      ...size,
      ariaLabel: label,
      definition: defineChart({ marks: [dot(rows, { x: "x", y: "y" })], scales: linear }),
    }),
  })
  await withMounted(Sized, props, async ({ section }) => {
    const svg = await find(section, "svg")
    const { width, height, aspectRatio } = svg.closest<HTMLElement>("div[id]")!.style
    expect({ width, height, aspectRatio }).toEqual(style)
  })
})

test("Canvas can draw the whole chart, or one mark over SVG axes", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    new Proxy({}, { get: (_, key) => (key === "measureText" ? () => ({ width: 10 }) : () => {}), set: () => true }) as never
  )
  const canvasChart = (mixed: boolean) =>
    Chart.make({
      name: "Dots",
      props: Props,
      ...(mixed ? {} : { renderer: canvasChartRenderer }),
      options: ({ rows, label }) => ({
        ariaLabel: label,
        definition: defineChart({
          marks: [dot(rows, { x: "x", y: "y", ...(mixed && { renderer: canvasChartRenderer }) })],
          scales: linear,
        }),
      }),
    })
  await withMounted(canvasChart(false), props, async ({ section }) => {
    await find(section, "canvas")
    expect(section.querySelector("svg")).toBeNull()
  })
  await withMounted(canvasChart(true), props, async ({ section }) => {
    await find(section, "canvas")
    expect(section.querySelector("svg")).not.toBeNull()
  })
  expectReleased()
  vi.restoreAllMocks()
})

test("onSelect maps points and empty clicks to events", async () => {
  const Events = UiSchema.TaggedEnum({ Picked: { y: Schema.Number }, Cleared: {} })
  const Pick = Chart.make({
    name: "Pick",
    props: Props,
    events: Events,
    options: ({ rows, label }) => ({
      ariaLabel: label,
      definition: defineChart({ marks: [dot(rows, { x: "x", y: "y" })], scales: linear, maxFocusDistance: 1 }),
    }),
    onSelect: (point) => (point ? Events.Picked({ y: point.datum.y }) : Events.Cleared()),
  })
  await withMounted(Pick, props, async ({ section, events }) => {
    const svg = await find(section, "svg")
    svg.focus()
    press(svg, "End")
    press(svg, "Enter")
    await vi.waitFor(() => expect(events).toEqual([{ _tag: "Picked", y: 20 }]))
    svg.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: -100, clientY: -100 }))
    await vi.waitFor(() => expect(events).toHaveLength(2))
    expect(events[1]).toEqual({ _tag: "Cleared" })
  })
})

test("a throwing onSelect fails the component and releases the chart", async () => {
  const Broken = Chart.make({
    name: "Broken",
    props: Props,
    events: Schema.String,
    onSelect: () => {
      throw new Error("select")
    },
    options: ({ rows, label }) => ({
      ariaLabel: label,
      definition: defineChart({ marks: [dot(rows, { x: "x", y: "y" })], scales: linear }),
    }),
  })
  await withMounted(Broken, props, async ({ section }) => {
    const svg = await find(section, "svg")
    svg.focus()
    press(svg, "Enter")
    await find(section, "[data-failed]")
    expectReleased()
  })
})

const scopedChart = () => {
  const log: Array<string> = []
  const Scoped = Chart.make({
    name: "Scoped",
    props: Props,
    setup: Effect.acquireRelease(
      Effect.sync(() => {
        log.push("acquired")
        return "Scoped label"
      }),
      () => Effect.sync(() => log.push("released"))
    ),
    options: ({ rows }, ariaLabel) => ({
      ariaLabel,
      definition: defineChart({ marks: [dot(rows, { x: "x", y: "y" })], scales: linear }),
    }),
  })
  return { Scoped, log }
}

test("a resource acquired in setup is released once, when its chart is removed", async () => {
  const { Scoped, log } = scopedChart()
  const Page = Html.component({
    name: "ScopedPage",
    props: Props,
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: () => null,
    view: (h) => h.main(h.props.rows.length > 0 && Scoped(h, { props: h.props })),
  })
  await withMounted(Page, props, async ({ section, setProps }) => {
    const svg = await find(section, "svg")
    expect(svg.getAttribute("aria-label")).toBe("Scoped label")
    setProps({ ...props, label: "Visitors" })
    await settle()
    expect(log).toEqual(["acquired"])
    setProps({ ...props, rows: [] })
    await vi.waitFor(() => expect(log).toEqual(["acquired", "released"]))
    expect(section.querySelector("main")).not.toBeNull()
  })
  expect(log).toEqual(["acquired", "released"])
  expectReleased()
})

test("a chart with a scoped setup launches as an app on its own", async () => {
  const { Scoped, log } = scopedChart()
  const app = Effect.runFork(Layer.launch(BrowserHost.mount(Scoped, props, document.body, { head: false })))
  await find(document, "svg")
  expect(log).toEqual(["acquired"])
  await Effect.runPromise(Fiber.interrupt(app))
  expect(log).toEqual(["acquired", "released"])
  expectReleased()
})

class Cursor extends Context.Service<Cursor, ReturnType<typeof trackedCursor>>()("test/Cursor") {}

test("a local Layer gives each dashboard its own cursor, set up once per chart", async () => {
  const cursors: Array<ReturnType<typeof trackedCursor>> = []
  const cursorLayer = Layer.effect(Cursor, Effect.sync(() => {
    const cursor = trackedCursor()
    cursors.push(cursor)
    return cursor
  }))
  let setups = 0
  const Linked = Chart.make({
    name: "Linked",
    props: Props,
    setup: Cursor.pipe(Effect.tap(() => Effect.sync(() => setups++))),
    options: ({ rows, label }, { cursor }) => ({
      ariaLabel: label,
      definition: defineChart({
        marks: [dot(rows, { x: "x", y: "y" })],
        scales: linear,
        cursor: { use: cursorHost, controller: cursor, mode: "focus", match: "x" },
        tooltip,
      }),
    }),
  })
  const Dashboard = Html.component({
    name: "Dashboard",
    props: Props,
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: () => null,
    view: (h) => h.div(["a", "b"].map((key) => Linked(h, { key, props: { ...h.props, label: key } }))),
  }).pipe(Component.provide(cursorLayer, { local: true }))
  const Page = Html.component({
    name: "Page",
    props: Props,
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: () => null,
    view: (h) =>
      h.main(["one", "two"].map((key) =>
        h.section.key(key).attr("data-board", key).children(Dashboard(h, { key, props: h.props }))
      )),
  })

  const shown = (board: Element) =>
    [...board.querySelectorAll<HTMLElement>(".ts-chart-tooltip")].filter((tooltip) => !tooltip.hidden).length

  await withMounted(Page, props, async ({ section, setProps }) => {
    await vi.waitFor(() => expect(section.querySelectorAll("svg")).toHaveLength(4))
    const [one, two] = [...section.querySelectorAll("[data-board]")] as [Element, Element]
    expect(cursors.map(({ subscribers }) => subscribers.size)).toEqual([2, 2])

    const svg = one.querySelector("svg")!
    svg.focus()
    press(svg, "End")
    await vi.waitFor(() => expect(shown(one)).toBe(2))
    expect(shown(two)).toBe(0)

    setProps({ ...props, rows: [...rows, { x: 2, y: 30 }] })
    await settle()
    expect(setups).toBe(4)
    expect(cursors).toHaveLength(2)
  })
  expect(cursors.map(({ subscribers }) => subscribers.size)).toEqual([0, 0])
  expectReleased()
})
