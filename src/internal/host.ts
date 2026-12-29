import { defineChart, type ChartRendererHostOptions, type ChartValue, type UniversalChartRenderer } from "@tanstack/charts"
import { mountChartRenderer } from "@tanstack/charts/renderer"
import { Effect } from "effect"

const inertRenderer: UniversalChartRenderer = {
  id: "inert",
  prerender: () => "",
  mount: (container) => ({
    renderer: inertRenderer,
    element: container,
    render: () => {},
    paintFocus: () => {},
    destroy: () => {},
  }),
}

const emptyDefinition = defineChart({ marks: [], scales: { x: null, y: null } })

/**
 * Opens a chart host that owns `node` until the Scope closes.
 *
 * TanStack attaches listeners and subscriptions before its first render, and
 * returns the handle that releases them only after it. A first render that
 * throws therefore leaks them. Mounting an empty chart cannot throw, so the
 * handle always exists before the caller's definition runs. The first real
 * render is an update to a different renderer, which TanStack treats as a
 * fresh surface.
 */
export const openHost = <D, X extends ChartValue, Y extends ChartValue>(node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() =>
      mountChartRenderer<D, X, Y>(node, {
        definition: emptyDefinition,
        renderer: inertRenderer,
        ariaLabel: "",
      })
    ),
    (host) => Effect.sync(() => host.destroy())
  )

const positive = (value: number | undefined): number | undefined =>
  value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined

/**
 * Gives the host node a definite size. Canvas surfaces fill their container
 * and collapse without one.
 */
export const sizeNode = (
  node: HTMLElement,
  size: Pick<ChartRendererHostOptions, "width" | "height" | "aspectRatio">
): void => {
  const ratio = positive(size.aspectRatio)
  node.style.width = size.width === undefined ? "100%" : `${size.width}px`
  node.style.minWidth = "0"
  if (size.height !== undefined) {
    node.style.height = `${size.height}px`
    node.style.aspectRatio = "auto"
  } else {
    node.style.height = ratio === undefined ? "320px" : "auto"
    node.style.aspectRatio = ratio === undefined ? "auto" : String(ratio)
  }
}
