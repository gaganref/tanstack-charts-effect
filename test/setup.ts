import { afterEach, vi } from "vitest"

// jsdom has no layout, so every element measures as a 640 by 220 box.
const box = () => new DOMRect(0, 0, 640, 220)
HTMLElement.prototype.getBoundingClientRect = box
SVGElement.prototype.getBoundingClientRect = box

/** Resources a chart takes from the page and must give back. */
export const held = {
  observers: new Set<object>(),
  fontListeners: new Set<unknown>(),
  documentListeners: 0,
}

class TrackedResizeObserver {
  observe() {
    held.observers.add(this)
  }
  unobserve() {}
  disconnect() {
    held.observers.delete(this)
  }
}
vi.stubGlobal("ResizeObserver", TrackedResizeObserver)

Object.defineProperty(document, "fonts", {
  value: {
    addEventListener: (_: string, listener: unknown) => held.fontListeners.add(listener),
    removeEventListener: (_: string, listener: unknown) => held.fontListeners.delete(listener),
  },
})

const add = document.addEventListener.bind(document)
const remove = document.removeEventListener.bind(document)
document.addEventListener = (type: string, ...rest: [any, any?]) => {
  if (type === "pointerdown") held.documentListeners++
  add(type, ...rest)
}
document.removeEventListener = (type: string, ...rest: [any, any?]) => {
  if (type === "pointerdown") held.documentListeners--
  remove(type, ...rest)
}

afterEach(() => {
  document.body.replaceChildren()
})
