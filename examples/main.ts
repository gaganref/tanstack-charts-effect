import { Effect, Layer, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { BrokenChart } from "./broken.js"
import { CanvasDots, MixedDots, SvgDots } from "./dense.js"
import { Board } from "./linked.js"
import { SalesChart, SalesEvent } from "./sales.js"

// `/?no-popover` shows where tooltips go in a browser without popovers.
if (new URLSearchParams(location.search).has("no-popover")) {
  Object.defineProperty(HTMLElement.prototype, "showPopover", { value: undefined })
}

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"]
const sales = (round: number) =>
  months.map((month, index) => ({ month, net: 20 + ((index * 7 + round * 5) % 30), gross: 60 + ((index * 11 + round * 3) % 40) }))
const trend = (step: number) => Array.from({ length: 14 }, (_, day) => ({ day, value: 10 + ((day * step) % 23) }))
const cloud = Array.from({ length: 2000 }, (_, id) => ({ id, x: (id * 0.618034 * 100) % 100, y: 50 + 40 * Math.sin(id / 40) + (id % 9) }))

const Message = UiSchema.TaggedEnum({
  ClickedRefresh: {},
  ClickedLocale: {},
  ClickedBreakTooltip: {},
  ClickedShowBroken: {},
  ClickedToggleCharts: {},
  OpenedMonth: { event: SalesEvent },
})

const Page = Html.component({
  name: "Page",
  model: Schema.Struct({
    round: Schema.Int,
    german: Schema.Boolean,
    breakTooltip: Schema.Boolean,
    broken: Schema.Boolean,
    mounted: Schema.Boolean,
    opened: Schema.Array(Schema.String),
  }),
  message: Message,
}).make({
  init: () => ({ round: 0, german: false, breakTooltip: false, broken: false, mounted: true, opened: [] }),
  update: {
    ClickedRefresh: ($) => $.evolve({ round: (round) => round + 1 }),
    ClickedLocale: ($) => $.evolve({ german: (german) => !german }),
    ClickedBreakTooltip: ($) => $.evolve({ breakTooltip: (value) => !value }),
    ClickedShowBroken: ($) => $.evolve({ broken: (value) => !value }),
    ClickedToggleCharts: ($) => $.evolve({ mounted: (value) => !value }),
    OpenedMonth: ($, { event }) => $.evolve({ opened: (opened) => [...opened, `${event.month} ${event.series}`] }),
  },
  view: (h, model) => {
    const button = (label: string, message: typeof Message.Type) =>
      h.button.attr("type", "button").on("click", message).children(label)
    return h.main(
      h.h1("TanStack Charts for Effect UI"),
      h.div.class("controls").children(
        button("New data", Message.ClickedRefresh()),
        button(model.german ? "Use US dollars" : "Use euros", Message.ClickedLocale()),
        button(model.breakTooltip ? "Repair the tooltip" : "Break the tooltip", Message.ClickedBreakTooltip()),
        button(model.broken ? "Hide the broken chart" : "Show a broken chart", Message.ClickedShowBroken()),
        button(model.mounted ? "Remove all charts" : "Add all charts", Message.ClickedToggleCharts())
      ),
      h.p.attr("role", "status").attr("data-opened", "").children(
        model.opened.length === 0 ? "No month opened yet" : `Opened: ${model.opened.join(", ")}`
      ),
      model.broken && h.section(
        h.h2("First render that throws"),
        BrokenChart(h, { props: {}, fallback: () => h.p.attr("data-fallback", "").children("This chart could not be drawn.") })
      ),
      model.mounted && [
        h.section.key("sales").children(
          h.h2("Custom tooltip"),
          SalesChart(h, {
            props: {
              rows: sales(model.round),
              locale: model.german ? "de-DE" : "en-US",
              currency: model.german ? "EUR" : "USD",
              breakTooltip: model.breakTooltip,
            },
            onEmit: (event) => Message.OpenedMonth({ event }),
          })
        ),
        h.section.key("boards").children(
          h.h2("Two boards, each with its own cursor"),
          Board(h, { key: "north", props: { title: "North", visits: trend(5), orders: trend(3) } }),
          Board(h, { key: "south", props: { title: "South", visits: trend(4), orders: trend(9) } })
        ),
        h.section.key("dense").children(
          h.h2("SVG, Canvas, and Canvas over SVG axes"),
          h.div.class("board").children(
            SvgDots(h, { props: { rows: cloud } }),
            CanvasDots(h, { props: { rows: cloud } }),
            MixedDots(h, { props: { rows: cloud } })
          )
        ),
      ]
    )
  },
})

Effect.runFork(Layer.launch(BrowserHost.mount(Page, {}, document.getElementById("app")!)))
