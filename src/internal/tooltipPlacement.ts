import type { ChartValue, DomChartDefinition } from "@tanstack/charts"
import { resolveChartTooltipPlacement } from "@tanstack/charts/tooltip/model"
import {
  portal,
  type ChartTooltipPortalExtension,
  type ChartTooltipPortalPositionContext,
} from "@tanstack/charts/tooltip/portal"

/**
 * Positions a tooltip whose body Effect UI renders on the next microtask.
 *
 * Measuring is deferred until that render has landed. The tooltip uses the
 * browser's top layer where popovers work. Elsewhere it stays inside the
 * chart, which keeps inherited styles and Tab order that TanStack's fallback
 * under `document.body` would lose.
 */
const afterBodyRender: ChartTooltipPortalExtension = {
  id: "effect-ui-tooltip",
  create(context, options) {
    const { container, element } = context
    let topLayer =
      typeof element.showPopover === "function" ? portal.create(context, options) : undefined
    let latest = 0

    const place = (next: ChartTooltipPortalPositionContext) => {
      if (topLayer) {
        topLayer.position(next)
        if (element.parentNode === container) return
        topLayer.destroy()
        topLayer = undefined
        container.append(element)
        Object.assign(element.style, { position: "absolute", zIndex: "1" })
      }
      const { left, top, placement } = resolveChartTooltipPlacement(
        next.anchor,
        { width: element.offsetWidth, height: element.offsetHeight },
        { left: 0, top: 0, right: next.scene.width, bottom: next.scene.height },
        next.placement,
        next.offset
      )
      element.style.left = `${left}px`
      element.style.top = `${top}px`
      element.dataset.placement = placement
    }

    return {
      update: (next) => topLayer?.update(next),
      position(next) {
        const request = ++latest
        queueMicrotask(() => {
          if (request === latest) place(next)
        })
        return true
      },
      hide() {
        latest++
        topLayer?.hide()
      },
      destroy() {
        latest++
        topLayer?.destroy()
      },
    }
  },
}

const withPlacement = <D, X extends ChartValue, Y extends ChartValue>(
  definition: DomChartDefinition<D, X, Y>
): DomChartDefinition<D, X, Y> => {
  const input = definition.tooltip
  if (!input) return definition
  if ("create" in input) {
    return { ...definition, tooltip: { use: input, portal: afterBodyRender } }
  }
  return input.portal ? definition : { ...definition, tooltip: { ...input, portal: afterBodyRender } }
}

/**
 * Adds the default positioning to a definition's tooltip, unless it chose its
 * own portal. TanStack redraws when a definition's identity changes, so the
 * same definition gives the same result.
 */
export const makeTooltipPlacer = <D, X extends ChartValue, Y extends ChartValue>() => {
  type Definition = DomChartDefinition<D, X, Y>
  let latest: { readonly source: Definition; readonly placed: Definition } | undefined
  return (source: Definition): Definition => {
    if (latest?.source !== source) latest = { source, placed: withPlacement(source) }
    return latest.placed
  }
}
