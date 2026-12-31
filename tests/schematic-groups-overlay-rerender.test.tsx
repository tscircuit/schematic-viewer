import { expect, test } from "bun:test"
import { JSDOM } from "jsdom"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { SchematicViewer } from "../lib/components/SchematicViewer"
import { renderToCircuitJson } from "../lib/dev/render-to-circuit-json"

const circuitJson = renderToCircuitJson(
  <board>
    <group name="Power">
      <resistor name="R1" resistance="1k" footprint="0402" schX={-2} />
      <capacitor name="C1" capacitance="1nF" footprint="0402" schX={2} />
      <trace from=".R1 > .pin2" to=".C1 > .pin1" />
    </group>
  </board>,
)

// jsdom has no SVG layout. Estimate bounds from the component rect that
// circuit-to-svg draws and from the position and size of each text.
const estimateBBox = (element: SVGElement) => {
  const read = (node: Element, name: string) =>
    Number.parseFloat(node.getAttribute(name) ?? "0")
  const boxes = [...element.querySelectorAll(".component-overlay")].map(
    (rect) => ({
      x: read(rect, "x"),
      y: read(rect, "y"),
      width: read(rect, "width"),
      height: read(rect, "height"),
    }),
  )
  const texts =
    element.tagName === "text" ? [element] : element.querySelectorAll("text")
  for (const text of texts) {
    const height = read(text, "font-size")
    const width = (text.textContent?.length ?? 0) * height * 0.6
    const anchor = text.getAttribute("text-anchor")
    const hanging = text.getAttribute("dominant-baseline") === "hanging"
    boxes.push({
      x:
        read(text, "x") -
        (anchor === "middle" ? width / 2 : anchor === "end" ? width : 0),
      y: read(text, "y") - (hanging ? 0 : height),
      width,
      height,
    })
  }
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  return {
    x,
    y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
  }
}

const installDom = () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost" })
  const names = [
    "window",
    "document",
    "Element",
    "Event",
    "HTMLElement",
    "SVGElement",
    "MouseEvent",
    "MutationObserver",
    "Node",
    "NodeFilter",
    "localStorage",
    "navigator",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "ResizeObserver",
    "getComputedStyle",
  ] as const
  const previous = Object.fromEntries(
    names.map((name) => [name, (globalThis as any)[name]]),
  )

  const size = { width: 800, height: 600 }
  dom.window.Element.prototype.getBoundingClientRect = () =>
    ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: size.width,
      bottom: size.height,
      ...size,
    }) as DOMRect
  Object.assign(dom.window.SVGElement.prototype, {
    getBBox(this: SVGElement) {
      return estimateBBox(this)
    },
  })
  // Chrome reports an empty viewBox for an SVG without the attribute.
  Object.defineProperty(dom.window.SVGElement.prototype, "viewBox", {
    get: () => ({ baseVal: { x: 0, y: 0, width: 0, height: 0 } }),
  })

  Object.assign(dom.window, {
    requestAnimationFrame: (cb: FrameRequestCallback) =>
      dom.window.setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: (id: number) => dom.window.clearTimeout(id),
  })

  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    Event: dom.window.Event,
    HTMLElement: dom.window.HTMLElement,
    SVGElement: dom.window.SVGElement,
    MouseEvent: dom.window.MouseEvent,
    MutationObserver: dom.window.MutationObserver,
    Node: dom.window.Node,
    NodeFilter: dom.window.NodeFilter,
    localStorage: dom.window.localStorage,
    navigator: dom.window.navigator,
    requestAnimationFrame: dom.window.requestAnimationFrame,
    cancelAnimationFrame: dom.window.cancelAnimationFrame,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    getComputedStyle: dom.window.getComputedStyle,
    IS_REACT_ACT_ENVIRONMENT: true,
  })

  return {
    dom,
    size,
    restore: () => {
      Object.assign(globalThis, previous, { IS_REACT_ACT_ENVIRONMENT: false })
      dom.window.close()
    },
  }
}

const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)))

const overlayCount = () =>
  document.querySelectorAll(".schematic-group-overlay").length

const run = async (
  change: (ctx: {
    dom: JSDOM
    size: { width: number; height: number }
    render: (props?: Record<string, unknown>) => Promise<void>
  }) => Promise<void>,
) => {
  const { dom, size, restore } = installDom()
  const root = createRoot(document.getElementById("root")!)
  const render = async (props: Record<string, unknown> = {}) => {
    await act(async () => {
      root.render(<SchematicViewer circuitJson={circuitJson} {...props} />)
    })
    await settle()
  }
  try {
    localStorage.setItem("schematic_viewer_show_groups", "true")
    await render()
    const before = overlayCount()
    expect(before).toBeGreaterThan(0)
    const svgBefore = document.querySelector(
      ".schematic-component-clickable > svg",
    )
    await change({ dom, size, render })
    // the schematic SVG really was re-rendered
    expect(
      document.querySelector(".schematic-component-clickable > svg") ===
        svgBefore,
    ).toBe(false)
    expect(overlayCount()).toBe(before)
  } finally {
    await act(async () => root.unmount())
    restore()
  }
}

test("group overlays survive a viewer resize", async () => {
  await run(async ({ dom, size }) => {
    size.width = 600
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.Event("resize"))
    })
    await settle()
  })
})

test("group overlays survive turning the grid on", async () => {
  await run(async ({ render }) => {
    await render({ debugGrid: true })
  })
})

test("group overlays survive turning ports on", async () => {
  await run(async ({ render }) => {
    await render({ showSchematicPorts: true })
  })
})

test("group overlays are still drawn after a resize", async () => {
  await run(async ({ dom, size }) => {
    size.width = 640
    size.height = 480
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.Event("resize"))
    })
    await settle()

    const svg = document.querySelector(".schematic-component-clickable > svg")!
    const snapshot = `${svg.outerHTML.replaceAll("><", ">\n<")}\n`
    const snapshotFile = Bun.file(
      new URL(
        "./__snapshots__/schematic-groups-overlay-rerender.snap.svg",
        import.meta.url,
      ),
    )
    if (process.env.BUN_UPDATE_SNAPSHOTS === "1") {
      await Bun.write(snapshotFile, snapshot)
    }
    expect(snapshot).toBe(await snapshotFile.text())
  })
})
