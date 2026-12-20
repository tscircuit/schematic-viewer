import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { JSDOM } from "jsdom"
import { act, useEffect, useRef } from "react"
import { createRoot } from "react-dom/client"
import { identity, type Matrix } from "transformation-matrix"
import { JlcPartAvailability } from "../lib/components/JlcPartAvailability"
import { useSchematicGroupsOverlay } from "../lib/hooks/useSchematicGroupsOverlay"
import { useSchematicSearch } from "../lib/hooks/useSchematicSearch"
import { useSchematicWarnings } from "../lib/hooks/useSchematicWarnings"

const installDom = () => {
  const dom = new JSDOM('<div id="root"></div>', {
    url: "http://localhost",
  })
  const previousGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    Element: globalThis.Element,
    Event: globalThis.Event,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
    getComputedStyle: globalThis.getComputedStyle,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  }

  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    Event: dom.window.Event,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    getComputedStyle: dom.window.getComputedStyle,
    IS_REACT_ACT_ENVIRONMENT: true,
  })

  return {
    dom,
    restore: () => {
      Object.assign(globalThis, previousGlobals)
      dom.window.close()
    },
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const patchSvgGeometry = (
  svg: SVGSVGElement,
  viewBox: { width: number; height: number },
  rectSize = { width: 400, height: 300 },
) => {
  Object.defineProperty(svg, "viewBox", {
    configurable: true,
    value: { baseVal: { x: 0, y: 0, ...viewBox } },
  })
  svg.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: rectSize.width,
      bottom: rectSize.height,
      width: rectSize.width,
      height: rectSize.height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect

  const origCreateElementNS = document.createElementNS.bind(document)
  const attachBBox = (el: Element) => {
    ;(el as unknown as { getBBox: () => unknown }).getBBox = () => ({
      x: 10,
      y: 20,
      width: 50,
      height: 20,
    })
    return el
  }

  for (const child of svg.querySelectorAll("*")) {
    attachBBox(child)
  }

  document.createElementNS = ((ns: string | null, tag: string) => {
    const el = origCreateElementNS(ns, tag)
    attachBBox(el)
    return el
  }) as typeof document.createElementNS

  return () => {
    document.createElementNS = origCreateElementNS
  }
}

test("useSchematicGroupsOverlay handles cyclic parent groups, deep nesting, zero viewBox, special IDs, and aligns labelBg", async () => {
  const { restore } = installDom()
  const reactRoot = createRoot(document.getElementById("root")!)
  const errors: unknown[] = []
  const origConsoleError = console.error
  console.error = (...args: unknown[]) => {
    errors.push(args)
  }

  const specialCompId = 'schematic_component_"quoted"'
  const deepGroups = Array.from({ length: 7 }, (_, i) => ({
    type: "source_group",
    source_group_id: `deep_${i}`,
    name: `Deep ${i}`,
    ...(i > 0 ? { parent_source_group_id: `deep_${i - 1}` } : {}),
  }))

  const circuitJson = [
    {
      type: "source_group",
      source_group_id: "cycle_a",
      name: "Cycle A",
      parent_source_group_id: "cycle_b",
    },
    {
      type: "source_group",
      source_group_id: "cycle_b",
      name: "Cycle B",
      parent_source_group_id: "cycle_a",
    },
    ...deepGroups,
    {
      type: "source_component",
      source_component_id: "sc_cycle",
      name: "R1",
      ftype: "simple_resistor",
      source_group_id: "cycle_a",
    },
    {
      type: "source_component",
      source_component_id: "sc_deep",
      name: "R2",
      ftype: "simple_resistor",
      source_group_id: "deep_6",
    },
    {
      type: "schematic_component",
      schematic_component_id: specialCompId,
      source_component_id: "sc_cycle",
      center: { x: 0, y: 0 },
      size: { width: 1, height: 1 },
    },
    {
      type: "schematic_component",
      schematic_component_id: "schematic_component_deep",
      source_component_id: "sc_deep",
      center: { x: 2, y: 0 },
      size: { width: 1, height: 1 },
    },
  ] as unknown as CircuitJson

  let restoreCreateEl: (() => void) | undefined

  const Harness = () => {
    const svgDivRef = useRef<HTMLDivElement | null>(null)
    useSchematicGroupsOverlay({
      svgDivRef,
      circuitJson,
      circuitJsonKey: "cyclic-and-deep",
      showGroups: true,
    })
    useEffect(() => {
      const svg = svgDivRef.current?.querySelector("svg") as SVGSVGElement
      if (svg) {
        restoreCreateEl = patchSvgGeometry(svg, { width: 0, height: 0 })
      }
    }, [])
    return (
      <div ref={svgDivRef}>
        <svg>
          <g data-schematic-component-id={specialCompId} />
          <g data-schematic-component-id="schematic_component_deep" />
        </svg>
      </div>
    )
  }

  try {
    await act(async () => {
      reactRoot.render(<Harness />)
    })
    await act(async () => {
      await sleep(40)
    })

    expect(errors).toEqual([])

    const labels = Array.from(
      document.querySelectorAll("text.schematic-group-overlay"),
    )
    expect(labels.length).toBeGreaterThanOrEqual(3)

    // Every rendered label must have a strictly positive finite font-size
    for (const label of labels) {
      const fontSize = Number(label.getAttribute("font-size"))
      expect(Number.isFinite(fontSize)).toBe(true)
      expect(fontSize).toBeGreaterThan(0)
    }

    // Verify Deep 6 exists and has positive font-size
    const deep6Label = labels.find((el) => el.textContent === "Deep 6")
    expect(deep6Label).toBeDefined()
    expect(Number(deep6Label!.getAttribute("font-size"))).toBeGreaterThan(0)

    // Verify labelBg sits behind groupLabel (labelBg.y < textBaseline <= labelBg.y + labelBg.height)
    const labelBg = deep6Label!.previousElementSibling as SVGRectElement
    expect(labelBg.tagName.toLowerCase()).toBe("rect")
    const bgY = Number(labelBg.getAttribute("y"))
    const bgHeight = Number(labelBg.getAttribute("height"))
    const textY = Number(deep6Label!.getAttribute("y"))
    expect(textY).toBeGreaterThan(bgY)
    expect(textY).toBeLessThanOrEqual(bgY + bgHeight)
  } finally {
    restoreCreateEl?.()
    console.error = origConsoleError
    await act(async () => reactRoot.unmount())
    restore()
  }
})

test("JlcPartAvailability handles invalid currency codes and non-finite price/stock without crashing", async () => {
  const { restore } = installDom()
  const reactRoot = createRoot(document.getElementById("root")!)
  try {
    await act(async () => {
      reactRoot.render(
        <JlcPartAvailability
          partNumber="C1234"
          platformConfig={{
            partsEngine: {
              findPart: () => ({}),
              fetchPartAvailability: async () => ({
                price: 0.25,
                currency: "NOT_ISO",
                stock: Number.NaN,
              }),
            },
          }}
        />,
      )
    })

    expect(document.body.textContent).toContain("0.25")
    expect(document.body.textContent).toContain("Stock unavailable")
    expect(document.body.textContent).not.toContain("NaN")

    await act(async () => {
      reactRoot.render(
        <JlcPartAvailability
          partNumber="C5678"
          platformConfig={{
            partsEngine: {
              findPart: () => ({}),
              fetchPartAvailability: async () => ({
                price: Number.NaN,
                currency: "USD",
                stock: Number.POSITIVE_INFINITY,
              }),
            },
          }}
        />,
      )
    })

    expect(document.body.textContent).toContain("Price unavailable")
    expect(document.body.textContent).toContain("Stock unavailable")
  } finally {
    await act(async () => reactRoot.unmount())
    restore()
  }
})

test("useSchematicWarnings defaults omitted callout x/y attributes to 0 instead of translate(null null)", async () => {
  const { restore } = installDom()
  const reactRoot = createRoot(document.getElementById("root")!)

  const Harness = () => {
    const svgDivRef = useRef<HTMLDivElement | null>(null)
    useSchematicWarnings({
      svgDivRef,
      svgContent: "svg",
      circuitJsonKey: "warn-1",
    })
    return (
      <div ref={svgDivRef}>
        <svg>
          <g
            className="schematic-warning"
            data-warning-id="w1"
            aria-label="Test warning"
          >
            <rect data-warning-reference="callout" width="80" height="20" />
          </g>
        </svg>
      </div>
    )
  }

  try {
    await act(async () => {
      reactRoot.render(<Harness />)
    })

    const icon = document.querySelector("[data-warning-icon]")
    expect(icon).not.toBeNull()
    expect(icon?.getAttribute("transform")).toBe("translate(0 0)")
  } finally {
    await act(async () => reactRoot.unmount())
    restore()
  }
})

test("useSchematicSearch falls back to target bounding rect when data-real-to-screen-transform is malformed", async () => {
  const { restore } = installDom()
  const reactRoot = createRoot(document.getElementById("root")!)
  let receivedProjection: Matrix | null = null
  let selectResult:
    | ReturnType<typeof useSchematicSearch>["handleSearchResultSelect"]
    | null = null

  const Harness = () => {
    const svgDivRef = useRef<HTMLDivElement | null>(null)
    const containerRef = useRef<HTMLDivElement | null>(null)
    const { handleSearchResultSelect } = useSchematicSearch({
      circuitJson: [],
      circuitJsonKey: "search-1",
      svgDivRef,
      containerRef,
      hasMultipleSheets: false,
      handleSelectSheet: () => {},
      svgString: "<svg></svg>",
      svgToScreenProjection: identity(),
      setSvgToScreenProjection: (m) => {
        receivedProjection = m
      },
      setIsInteractionEnabled: () => {},
    })
    selectResult = handleSearchResultSelect

    useEffect(() => {
      const container = containerRef.current!
      container.getBoundingClientRect = () =>
        ({
          left: 0,
          top: 0,
          right: 400,
          bottom: 300,
          width: 400,
          height: 300,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect

      const svg = svgDivRef.current!.querySelector("svg") as SVGSVGElement
      ;(svg as unknown as { getScreenCTM: () => Matrix }).getScreenCTM = () =>
        identity()

      const target = svg.querySelector(
        '[data-schematic-component-id="comp_1"]',
      ) as SVGGraphicsElement
      target.getBoundingClientRect = () =>
        ({
          left: 100,
          top: 100,
          right: 140,
          bottom: 120,
          width: 40,
          height: 20,
          x: 100,
          y: 100,
          toJSON: () => ({}),
        }) as DOMRect
    }, [])

    return (
      <div ref={containerRef}>
        <div ref={svgDivRef}>
          <svg data-real-to-screen-transform="malformed(transform)">
            <g data-schematic-component-id="comp_1" />
          </svg>
        </div>
      </div>
    )
  }

  try {
    await act(async () => {
      reactRoot.render(<Harness />)
    })

    expect(() =>
      selectResult!({
        kind: "component",
        label: "R1",
        target: { type: "schematic_component", id: "comp_1" },
        focusPoint: { x: 1, y: 2 },
      }),
    ).not.toThrow()
    expect(receivedProjection).not.toBeNull()
  } finally {
    await act(async () => reactRoot.unmount())
    restore()
  }
})
