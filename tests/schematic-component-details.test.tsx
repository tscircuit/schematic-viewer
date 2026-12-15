import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import type {
  FetchPartAvailabilityParams,
  PlatformConfig,
} from "@tscircuit/props"
import { JSDOM } from "jsdom"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { SchematicComponentDetailsTooltip } from "../lib/components/SchematicComponentDetailsTooltip"
import { SchematicViewer } from "../lib/components/SchematicViewer"
import { renderToCircuitJson } from "../lib/dev/render-to-circuit-json"
import {
  type SourceComponent,
  type ComponentWarning,
  getFootprintPreviewUrl,
  getPcbComponentPreview,
  getSchematicComponentDetails,
  getSourceComponentInfoEntries,
  getSupplierPartNumberEntries,
} from "../lib/utils/component-details"

const renderedCircuitJson = renderToCircuitJson(
  <board width="12mm" height="12mm">
    <resistor
      name="R1"
      resistance={1000}
      manufacturerPartNumber="RC0603FR-071KL"
      supplierPartNumbers={{
        jlcpcb: ["C2040", "2040"],
        lcsc: ["C2040"],
        mouser: ["123-EXAMPLE"],
      }}
      footprint="0603"
      schX={-2}
      pcbX={-2}
    />
    <capacitor name="C1" capacitance="1uF" footprint="0603" schX={2} pcbX={2} />
  </board>,
)

const circuitJson: CircuitJson = [
  ...renderedCircuitJson,
  {
    type: "pcb_trace",
    pcb_trace_id: "pcb_trace_preview_context",
    route: [
      { route_type: "wire", x: -6, y: 0, width: 0.15, layer: "top" },
      { route_type: "wire", x: 6, y: 0, width: 0.15, layer: "top" },
    ],
  },
]

const componentWarnings: ComponentWarning[] = [
  {
    type: "source_property_ignored_warning",
    source_property_ignored_warning_id: "ignored_property",
    error_type: "source_property_ignored_warning",
    source_component_id: "source_component_0",
    property_name: "schWidth",
    message: "R1 schWidth was ignored",
  },
  {
    type: "schematic_manual_edit_conflict_warning",
    schematic_manual_edit_conflict_warning_id: "manual_conflict",
    warning_type: "schematic_manual_edit_conflict_warning",
    schematic_component_id: "schematic_component_0",
    source_component_id: "source_component_0",
    message: "R1 has conflicting placements",
  },
  {
    type: "schematic_component_overlap_warning",
    schematic_component_overlap_warning_id: "overlap",
    warning_type: "schematic_component_overlap_warning",
    schematic_component_ids: ["schematic_component_0", "schematic_component_1"],
    message: "R1 overlaps C1",
  },
  {
    type: "schematic_element_outside_sheet_warning",
    schematic_element_outside_sheet_warning_id: "outside_sheet",
    warning_type: "schematic_element_outside_sheet_warning",
    schematic_sheet_id: "sheet_0",
    schematic_element_type: "schematic_component",
    schematic_element_id: "schematic_component_0",
    message: "R1 is outside its sheet",
  },
  {
    type: "pcb_connector_not_in_accessible_orientation_warning",
    pcb_connector_not_in_accessible_orientation_warning_id: "orientation",
    warning_type: "pcb_connector_not_in_accessible_orientation_warning",
    pcb_component_id: "pcb_component_0",
    facing_direction: "x-",
    recommended_facing_direction: "x+",
    message: "R1 faces inward",
  },
  {
    type: "source_property_ignored_warning",
    source_property_ignored_warning_id: "other_property",
    error_type: "source_property_ignored_warning",
    source_component_id: "source_component_1",
    property_name: "schWidth",
    message: "C1 schWidth was ignored",
  },
]

const circuitJsonWithoutWarnings = circuitJson.filter(
  (element) => !element.type.endsWith("_warning"),
)
const circuitJsonWithWarnings = [
  ...circuitJsonWithoutWarnings,
  ...componentWarnings,
]

test("component warnings match source, schematic, PCB, and shared references once", () => {
  const resistor = getSchematicComponentDetails(
    circuitJsonWithWarnings,
    "schematic_component_0",
  )!
  expect(resistor.warnings).toEqual(componentWarnings.slice(0, 5))
  const capacitor = getSchematicComponentDetails(
    circuitJsonWithWarnings,
    "schematic_component_1",
  )!
  expect(capacitor.warnings).toEqual([
    componentWarnings[2],
    componentWarnings[5],
  ])
  expect(
    getSchematicComponentDetails(
      circuitJsonWithoutWarnings,
      "schematic_component_0",
    )!.warnings,
  ).toEqual([])
})

const installDom = () => {
  const dom = new JSDOM('<div id="root"></div>', {
    url: "http://localhost",
  })
  const previousGlobals = {
    fetch: globalThis.fetch,
    window: globalThis.window,
    document: globalThis.document,
    Element: globalThis.Element,
    Event: globalThis.Event,
    HTMLElement: globalThis.HTMLElement,
    MouseEvent: globalThis.MouseEvent,
    MutationObserver: globalThis.MutationObserver,
    Node: globalThis.Node,
    ResizeObserver: globalThis.ResizeObserver,
    getComputedStyle: globalThis.getComputedStyle,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  }

  class TestResizeObserver {
    constructor(private callback: ResizeObserverCallback) {}

    observe() {
      this.callback([], this as unknown as ResizeObserver)
    }

    disconnect() {}
  }

  Object.assign(globalThis, {
    fetch: async () => Response.json({ components: [] }),
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    Event: dom.window.Event,
    HTMLElement: dom.window.HTMLElement,
    MouseEvent: dom.window.MouseEvent,
    MutationObserver: dom.window.MutationObserver,
    Node: dom.window.Node,
    ResizeObserver: TestResizeObserver,
    getComputedStyle: dom.window.getComputedStyle,
    IS_REACT_ACT_ENVIRONMENT: true,
  })

  Object.assign(dom.window, {
    ResizeObserver: TestResizeObserver,
    requestAnimationFrame: (callback: FrameRequestCallback) =>
      dom.window.setTimeout(() => callback(Date.now()), 0),
    cancelAnimationFrame: (frameId: number) => dom.window.clearTimeout(frameId),
  })

  Object.assign(globalThis, {
    requestAnimationFrame: dom.window.requestAnimationFrame,
    cancelAnimationFrame: dom.window.cancelAnimationFrame,
  })

  const originalGetBoundingClientRect =
    dom.window.Element.prototype.getBoundingClientRect
  dom.window.Element.prototype.getBoundingClientRect = function () {
    const schematicComponentId = this.getAttribute(
      "data-schematic-component-id",
    )
    if (schematicComponentId === "schematic_component_0") {
      return {
        x: 280,
        y: 240,
        left: 280,
        top: 240,
        right: 360,
        bottom: 300,
        width: 80,
        height: 60,
        toJSON: () => {},
      } as DOMRect
    }
    if (schematicComponentId) {
      return {
        x: 480,
        y: 240,
        left: 480,
        top: 240,
        right: 560,
        bottom: 300,
        width: 80,
        height: 60,
        toJSON: () => {},
      } as DOMRect
    }
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 800,
      bottom: 600,
      width: 800,
      height: 600,
      toJSON: () => {},
    } as DOMRect
  }

  return {
    dom,
    restore: () => {
      dom.window.Element.prototype.getBoundingClientRect =
        originalGetBoundingClientRect
      Object.assign(globalThis, {
        ...previousGlobals,
        IS_REACT_ACT_ENVIRONMENT: false,
      })
      dom.window.close()
    },
  }
}

test("component details include source values and the footprinter string", () => {
  const schematicComponent = circuitJson.find(
    (element) => element.type === "schematic_component",
  )!
  const details = getSchematicComponentDetails(
    circuitJson,
    schematicComponent.schematic_component_id,
  )

  expect(details?.sourceComponent.name).toBe("R1")
  expect(details?.footprinterString).toBe("res0603")
  const resistorInfo = getSourceComponentInfoEntries(details!.sourceComponent)
  expect(resistorInfo[0]).toEqual({
    key: "name",
    label: "name",
    value: "R1",
  })
  expect(resistorInfo).toContainEqual({
    key: "resistance",
    label: "resistance",
    value: '"1k"',
  })
  expect(resistorInfo).toContainEqual({
    key: "manufacturer_part_number",
    label: "manufacturer_part_number",
    value: '"RC0603FR-071KL"',
  })
  expect(
    resistorInfo.some((entry) => entry.key === "are_pins_interchangeable"),
  ).toBe(false)
  expect(
    resistorInfo.some((entry) => entry.key === "supplier_part_numbers"),
  ).toBe(false)
  expect(getSupplierPartNumberEntries(details!.sourceComponent)).toEqual([
    {
      key: "supplier_part_numbers.jlcpcb",
      label: "jlcpcb",
      links: [
        {
          partNumber: "C2040",
          href: "https://jlcpcb.com/partdetail/C2040",
        },
      ],
    },
    {
      key: "supplier_part_numbers.lcsc",
      label: "lcsc",
      links: [
        {
          partNumber: "C2040",
          href: "https://www.lcsc.com/product-detail/C2040.html",
        },
      ],
    },
  ])

  const capacitor = circuitJson.find(
    (element): element is SourceComponent =>
      element.type === "source_component" &&
      element.ftype === "simple_capacitor" &&
      element.name === "C1",
  )!
  expect(getSourceComponentInfoEntries(capacitor)).toContainEqual({
    key: "capacitance",
    label: "capacitance",
    value: '"1uF"',
  })
})

test("footprint previews use the selected component's actual PCB elements", () => {
  const details = getSchematicComponentDetails(
    circuitJson,
    "schematic_component_0",
  )!
  const preview = getPcbComponentPreview(
    circuitJson,
    details.pcbComponent!.pcb_component_id,
  )!
  const previewUrl = getFootprintPreviewUrl(
    preview.circuitJson,
    preview.viewBox,
  )
  expect(previewUrl).toStartWith("data:image/svg+xml;charset=utf-8,")
  const svg = decodeURIComponent(previewUrl.split(",")[1]!)
  const previewDocument = new JSDOM(svg, { contentType: "image/svg+xml" })
    .window.document
  expect(previewDocument.documentElement.getAttribute("width")).toBe("320")
  expect(previewDocument.documentElement.getAttribute("height")).toBe("240")
  expect(svg).toContain("R1")
  expect(
    previewDocument.querySelectorAll('[data-type="pcb_smtpad"]').length,
  ).toBeGreaterThan(0)
  expect(
    previewDocument.querySelectorAll('[href^="http"], [src^="http"]'),
  ).toHaveLength(0)
  expect(preview.circuitJson).toContainEqual(
    expect.objectContaining({
      type: "pcb_silkscreen_text",
      pcb_component_id: details.pcbComponent!.pcb_component_id,
      text: "R1",
    }),
  )
  expect(preview.circuitJson).toContainEqual(
    expect.objectContaining({ type: "pcb_board" }),
  )
  expect(preview.circuitJson).toContainEqual(
    expect.objectContaining({
      type: "pcb_trace",
      pcb_trace_id: "pcb_trace_preview_context",
    }),
  )
  const capacitor = circuitJson.find(
    (element): element is SourceComponent =>
      element.type === "source_component" && element.name === "C1",
  )!
  expect(preview.circuitJson).toContainEqual(
    expect.objectContaining({
      type: "pcb_component",
      source_component_id: capacitor.source_component_id,
    }),
  )
})

test("component details use compact styling and close on zoom or outside click", async () => {
  const { dom, restore } = installDom()
  const reactRoot = createRoot(document.getElementById("root")!)

  try {
    await act(async () => {
      reactRoot.render(
        <SchematicViewer
          circuitJson={circuitJsonWithWarnings}
          containerStyle={{ width: 800, height: 600 }}
        />,
      )
    })
    await act(
      () => new Promise<void>((resolve) => dom.window.setTimeout(resolve, 10)),
    )

    const component = document.querySelector(
      '[data-schematic-component-id="schematic_component_0"]',
    )!
    expect(component).not.toBeNull()

    await act(async () => {
      component.dispatchEvent(
        new dom.window.MouseEvent("mousedown", {
          bubbles: true,
          clientX: 320,
          clientY: 270,
        }),
      )
      component.dispatchEvent(
        new dom.window.MouseEvent("click", {
          bubbles: true,
          clientX: 320,
          clientY: 270,
        }),
      )
    })

    const tooltip = document.querySelector(
      "[data-schematic-component-details-tooltip]",
    )
    expect(tooltip).not.toBeNull()
    const warnings = tooltip?.querySelector('[aria-label="Component warnings"]')
    expect(warnings?.querySelectorAll("li")).toHaveLength(5)
    expect(warnings?.textContent).toContain("Warnings (5)")
    for (const warning of componentWarnings.slice(0, 5)) {
      expect(warnings?.textContent).toContain(warning.message)
    }
    expect(warnings?.textContent).not.toContain("C1 schWidth was ignored")

    expect((tooltip as HTMLElement).style.borderRadius).toBe("4px")
    expect((tooltip?.firstElementChild as HTMLElement).style.padding).toBe(
      "8px",
    )
    const nameLabel = Array.from(tooltip?.querySelectorAll("dt") ?? []).find(
      (element) => element.textContent === "name",
    )
    expect(nameLabel?.nextElementSibling?.textContent).toBe("R1")
    expect(tooltip?.firstElementChild?.tagName).toBe("DL")
    expect(tooltip?.querySelector("button")).toBeNull()
    expect(tooltip?.textContent).not.toContain("Resistor")
    expect(tooltip?.textContent).toContain('"1k"')
    expect(tooltip?.textContent).not.toContain("supplier_part_numbers")
    expect(tooltip?.textContent).toContain("res0603")
    const partLinks = Array.from(tooltip?.querySelectorAll("a") ?? [])
    expect(partLinks).toHaveLength(3)
    expect(partLinks.map((link) => link.textContent)).toEqual([
      "RC0603FR-071KL",
      "C2040",
      "C2040",
    ])
    expect(partLinks.map((link) => link.getAttribute("href"))).toEqual([
      "https://tscircuit.com/datasheets/RC0603FR-071KL",
      "https://jlcpcb.com/partdetail/C2040",
      "https://www.lcsc.com/product-detail/C2040.html",
    ])
    expect(partLinks[0].getAttribute("style")).toBe(
      partLinks[1].getAttribute("style"),
    )
    expect(
      partLinks.every(
        (link) =>
          link.getAttribute("target") === "_blank" &&
          link.getAttribute("rel") === "noreferrer noopener",
      ),
    ).toBe(true)
    const previewImage = tooltip?.querySelector("img")!
    const previewUrl = previewImage.getAttribute("src")!
    const previewFrame = previewImage.parentElement!
    expect(previewUrl).toStartWith("data:image/svg+xml;charset=utf-8,")
    expect(previewImage.getAttribute("alt")).toBe("R1 res0603 PCB footprint")
    expect(previewFrame.style.borderRadius).toBe("2px")

    const previewSvg = decodeURIComponent(previewUrl.split(",")[1]!)
    // Use a wider canvas to capture the frame visible around the contained image.
    const previewSnapshot = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="240">
<rect width="420" height="240" fill="${previewFrame.style.backgroundColor}"/>
<g transform="translate(50 0)">
${previewSvg.replaceAll("><", ">\n<")}
</g>
</svg>
`
    const snapshotFile = Bun.file(
      new URL(
        "./__snapshots__/schematic-component-details-pcb-preview.snap.svg",
        import.meta.url,
      ),
    )
    if (process.env.BUN_UPDATE_SNAPSHOTS === "1") {
      await Bun.write(snapshotFile, previewSnapshot)
    }
    expect(previewSnapshot).toBe(await snapshotFile.text())

    const svgContainer = document.querySelector(
      ".schematic-component-clickable",
    ) as HTMLElement
    const transformBeforeScroll = svgContainer.style.transform
    for (const target of [tooltip!, tooltip!.querySelector("img")!]) {
      const scrollEvent = new dom.window.WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        deltaY: 100,
      })
      await act(async () => {
        target.dispatchEvent(scrollEvent)
      })
      expect(scrollEvent.defaultPrevented).toBe(false)
      expect(svgContainer.style.transform).toBe(transformBeforeScroll)
      expect(
        document.querySelector("[data-schematic-component-details-tooltip]"),
      ).toBe(tooltip)
    }

    const viewerContainer = tooltip?.parentElement
    await act(async () => {
      viewerContainer?.dispatchEvent(
        new dom.window.WheelEvent("wheel", {
          bubbles: true,
          clientX: 320,
          clientY: 270,
          deltaY: -100,
        }),
      )
    })
    expect(
      document.querySelector("[data-schematic-component-details-tooltip]"),
    ).toBeNull()

    await act(async () => {
      component.dispatchEvent(
        new dom.window.MouseEvent("click", {
          bubbles: true,
          clientX: 320,
          clientY: 270,
        }),
      )
    })
    expect(
      document.querySelector("[data-schematic-component-details-tooltip]"),
    ).not.toBeNull()

    await act(async () => {
      document.body.dispatchEvent(
        new dom.window.MouseEvent("mousedown", { bubbles: true }),
      )
    })
    expect(
      document.querySelector("[data-schematic-component-details-tooltip]"),
    ).toBeNull()
  } finally {
    await act(async () => reactRoot.unmount())
    await new Promise<void>((resolve) => dom.window.setTimeout(resolve, 0))
    restore()
  }
})

test("the component popup omits its warnings section when no warnings apply", () => {
  const details = getSchematicComponentDetails(
    circuitJsonWithoutWarnings,
    "schematic_component_0",
  )!
  const html = renderToStaticMarkup(
    <SchematicComponentDetailsTooltip
      sourceComponent={details.sourceComponent}
      warnings={details.warnings}
      left={0}
      top={0}
      width={300}
      maxHeight={400}
    />,
  )
  expect(html).toContain("R1 component details")
  expect(html).not.toContain("Component warnings")
})

test("JLC lookup shows a loader, ignores old selections, and refreshes on reopen", async () => {
  const { restore } = installDom()
  const reactRoot = createRoot(document.getElementById("root")!)
  const requests: {
    url: string
    signal: AbortSignal
    resolve: (response: Response) => void
  }[] = []
  globalThis.fetch = ((url, options) =>
    new Promise<Response>((resolve) => {
      requests.push({
        url: String(url),
        signal: options!.signal!,
        resolve,
      })
    })) as typeof fetch
  const renderPart = (partNumber?: string) => (
    <SchematicComponentDetailsTooltip
      sourceComponent={{
        type: "source_component",
        source_component_id: partNumber ?? "no-jlc",
        name: "R1",
        ftype: "simple_resistor",
        resistance: 1000,
        supplier_part_numbers: partNumber ? { jlcpcb: [partNumber] } : {},
      }}
      left={0}
      top={0}
      width={300}
      maxHeight={500}
    />
  )
  try {
    await act(async () => reactRoot.render(renderPart()))
    expect(requests).toHaveLength(0)
    await act(async () => reactRoot.render(renderPart("C1525")))
    expect(
      document.querySelector('[role="status"]')?.getAttribute("aria-busy"),
    ).toBe("true")
    expect(document.body.textContent).toContain("Loading price and stock")
    expect(requests[0].url).toBe(
      "https://jlcsearch.tscircuit.com/api/search?q=C1525&limit=1",
    )

    await act(async () => reactRoot.render(renderPart("C2040")))
    expect(requests[0].signal.aborted).toBe(true)
    await act(async () => {
      requests[0].resolve(
        Response.json({ components: [{ lcsc: 1525, price: 99, stock: 999 }] }),
      )
      requests[1].resolve(
        Response.json({
          components: [{ lcsc: 2040, price: 0.006, stock: 1234 }],
        }),
      )
    })
    expect(document.body.textContent).toContain("$0.006")
    expect(document.body.textContent).toContain("1,234 in stock")
    expect(document.body.textContent).not.toContain("$99")
    expect(
      document.querySelector('[role="status"]')?.getAttribute("aria-busy"),
    ).toBe("false")

    await act(async () => reactRoot.render(null))
    expect(requests[1].signal.aborted).toBe(true)
    await act(async () => reactRoot.render(renderPart("C2040")))
    expect(requests).toHaveLength(3)
    await act(async () =>
      requests[2].resolve(new Response(null, { status: 503 })),
    )
    expect(document.body.textContent).toContain("Price unavailable")
    expect(document.body.textContent).toContain("Stock unavailable")
    expect(document.querySelector("a")?.textContent).toBe("C2040")
  } finally {
    await act(async () => reactRoot.unmount())
    restore()
  }
})

test("component inspection forwards platform availability providers and keeps links and local previews", async () => {
  const { dom, restore } = installDom()
  const reactRoot = createRoot(document.getElementById("root")!)
  const requests: string[] = []
  globalThis.fetch = (async (url: RequestInfo | URL) => {
    requests.push(String(url))
    throw new Error("Unexpected default service request")
  }) as unknown as typeof fetch
  const availabilityCalls: FetchPartAvailabilityParams[] = []
  const platformFetch = globalThis.fetch
  const platformConfig: PlatformConfig = {
    platformFetch,
    partsEngine: {
      findPart: () => ({}),
      async fetchPartAvailability(params) {
        expect(params.signal?.aborted).toBe(false)
        availabilityCalls.push(params)
        return { price: 0.02, stock: 1234, currency: "EUR" }
      },
    },
  }
  try {
    await act(async () => {
      reactRoot.render(
        <SchematicViewer
          circuitJson={circuitJsonWithWarnings}
          platformConfig={platformConfig}
          containerStyle={{ width: 800, height: 600 }}
        />,
      )
    })
    await act(
      () => new Promise<void>((resolve) => dom.window.setTimeout(resolve, 10)),
    )
    const component = document.querySelector(
      '[data-schematic-component-id="schematic_component_0"]',
    )!
    expect(component).not.toBeNull()
    await act(async () => {
      component.dispatchEvent(
        new dom.window.MouseEvent("mousedown", {
          bubbles: true,
          clientX: 320,
          clientY: 270,
        }),
      )
      component.dispatchEvent(
        new dom.window.MouseEvent("click", {
          bubbles: true,
          clientX: 320,
          clientY: 270,
        }),
      )
    })
    const tooltip = document.querySelector(
      "[data-schematic-component-details-tooltip]",
    )!
    expect(tooltip).not.toBeNull()
    expect(tooltip.textContent).toContain("R1")
    expect(tooltip.textContent).toContain("C2040")
    expect(tooltip.textContent).toContain("RC0603FR-071KL")
    expect(tooltip.textContent).toContain("res0603")
    expect(tooltip.textContent).toContain("Warnings (5)")
    const previewUrl = tooltip.querySelector("img")?.getAttribute("src")!
    expect(previewUrl).toStartWith("data:image/svg+xml;charset=utf-8,")
    expect(decodeURIComponent(previewUrl.split(",")[1]!)).toContain("<svg")
    expect(
      tooltip.querySelector('a[href="https://jlcpcb.com/partdetail/C2040"]'),
    ).not.toBeNull()
    expect(
      tooltip.querySelector(
        'a[href="https://www.lcsc.com/product-detail/C2040.html"]',
      ),
    ).not.toBeNull()
    expect(tooltip.textContent).toContain("€0.02")
    expect(tooltip.textContent).toContain("1,234 in stock")
    expect(availabilityCalls).toHaveLength(1)
    expect(availabilityCalls[0]?.supplierName).toBe("jlcpcb")
    expect(availabilityCalls[0]?.supplierPartNumber).toBe("C2040")
    expect(availabilityCalls[0]?.platformFetch).toBe(platformFetch)
    expect(document.querySelector("svg")).not.toBeNull()
    expect(requests).toEqual([])
  } finally {
    await act(async () => reactRoot.unmount())
    restore()
  }
})

test("undefined platform availability stays unknown without fallback and retains its local thumbnail", async () => {
  const { restore } = installDom()
  const reactRoot = createRoot(document.getElementById("root")!)
  const details = getSchematicComponentDetails(
    circuitJsonWithWarnings,
    "schematic_component_0",
  )!
  const requests: string[] = []
  globalThis.fetch = (async (url: RequestInfo | URL) => {
    requests.push(String(url))
    throw new Error("Platform availability must not fall back to fetch")
  }) as unknown as typeof fetch
  let lookupCalls = 0
  try {
    await act(async () =>
      reactRoot.render(
        <SchematicComponentDetailsTooltip
          sourceComponent={details.sourceComponent}
          footprintPreviewCircuitJson={details.footprintPreviewCircuitJson}
          footprintPreviewViewBox={details.footprintPreviewViewBox}
          platformConfig={{
            partsEngine: {
              findPart: () => ({}),
              fetchPartAvailability() {
                lookupCalls++
                return undefined
              },
            },
          }}
          left={0}
          top={0}
          width={300}
          maxHeight={400}
        />,
      ),
    )
    expect(lookupCalls).toBe(1)
    expect(document.body.textContent).toContain("Price unavailable")
    expect(document.body.textContent).toContain("Stock unavailable")
    expect(document.querySelector("img")?.getAttribute("src")).toStartWith(
      "data:image/svg+xml;charset=utf-8,",
    )
    expect(
      document.querySelector('a[href^="https://jlcpcb.com"]'),
    ).not.toBeNull()
    expect(requests).toEqual([])
  } finally {
    await act(async () => reactRoot.unmount())
    restore()
  }
})

test("component price lookup delegates to platformFetch when no availability provider is configured", async () => {
  const { restore } = installDom()
  const reactRoot = createRoot(document.getElementById("root")!)
  const details = getSchematicComponentDetails(
    circuitJson,
    "schematic_component_0",
  )!
  globalThis.fetch = (() => {
    throw new Error("Configured component requests must use platformFetch")
  }) as unknown as typeof fetch
  const requests: Array<{ input: unknown; init?: RequestInit }> = []
  const platformFetch = (async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => {
    requests.push({ input, init })
    return Response.json({
      components: [{ lcsc: 2040, price: 0.12, stock: 42 }],
    })
  }) as typeof fetch
  try {
    await act(async () =>
      reactRoot.render(
        <SchematicComponentDetailsTooltip
          sourceComponent={details.sourceComponent}
          platformConfig={{ platformFetch }}
          left={0}
          top={0}
          width={300}
          maxHeight={400}
        />,
      ),
    )
    expect(requests).toHaveLength(1)
    expect(String(requests[0]!.input)).toContain("q=C2040")
    expect(requests[0]!.init?.signal?.aborted).toBe(false)
    expect(document.body.textContent).toContain("$0.12")
    expect(document.body.textContent).toContain("42 in stock")
  } finally {
    await act(async () => reactRoot.unmount())
    expect(requests[0]?.init?.signal?.aborted).toBe(true)
    restore()
  }
})

test("chips show their datasheet description, or a hyphen when it can't be loaded", async () => {
  const { dom, restore } = installDom()
  const reactRoot = createRoot(document.getElementById("root")!)
  const requests: {
    url: string
    signal: AbortSignal
    resolve: (response: Response) => void
  }[] = []
  globalThis.fetch = ((url, options) =>
    new Promise<Response>((resolve) => {
      requests.push({
        url: String(url),
        signal: options!.signal!,
        resolve,
      })
    })) as typeof fetch
  const renderComponent = (
    ftype: "simple_chip" | "simple_resistor",
    manufacturerPartNumber?: string,
  ) => (
    <SchematicComponentDetailsTooltip
      sourceComponent={
        {
          type: "source_component",
          source_component_id: `${ftype}-${manufacturerPartNumber}`,
          name: "U2",
          ftype,
          manufacturer_part_number: manufacturerPartNumber,
        } as SourceComponent
      }
      left={0}
      top={0}
      width={300}
      maxHeight={500}
    />
  )
  const getDescription = () =>
    Array.from(document.querySelectorAll("dt")).find(
      (element) => element.textContent === "description",
    )?.nextElementSibling?.textContent
  try {
    await act(async () =>
      reactRoot.render(renderComponent("simple_resistor", "RC0603FR-071KL")),
    )
    await act(async () => reactRoot.render(renderComponent("simple_chip")))
    expect(getDescription()).toBeUndefined()
    expect(document.querySelector("a")).toBeNull()
    expect(requests).toHaveLength(0)

    await act(async () =>
      reactRoot.render(renderComponent("simple_chip", "BQ24074RGTR")),
    )
    expect(getDescription()).toBe("Loading…")
    expect(requests[0].url).toBe(
      "https://api.tscircuit.com/datasheets/get?chip_name=BQ24074RGTR",
    )
    await act(async () =>
      requests[0].resolve(
        Response.json({
          datasheet: { ai_description: "Single-cell Li-ion charger" },
        }),
      ),
    )
    expect(getDescription()).toBe("Single-cell Li-ion charger")

    await act(async () =>
      reactRoot.render(renderComponent("simple_chip", "UNKNOWN/1")),
    )
    expect(getDescription()).toBe("Loading…")
    expect(requests[1].url).toBe(
      "https://api.tscircuit.com/datasheets/get?chip_name=UNKNOWN%2F1",
    )
    expect(document.querySelector("a")?.href).toBe(
      "https://tscircuit.com/datasheets/UNKNOWN%2F1",
    )
    await act(async () =>
      requests[1].resolve(
        Response.json(
          { error: { error_code: "datasheet_not_found" } },
          { status: 404 },
        ),
      ),
    )
    expect(getDescription()).toBe("-")

    await act(async () =>
      reactRoot.render(renderComponent("simple_chip", "NO-DESCRIPTION")),
    )
    await act(async () =>
      requests[2].resolve(
        Response.json({ datasheet: { ai_description: null } }),
      ),
    )
    expect(getDescription()).toBe("-")

    const longDescription = `${"Long description ".repeat(8)}ends here.`
    await act(async () =>
      reactRoot.render(renderComponent("simple_chip", "LONG-DESCRIPTION")),
    )
    await act(async () =>
      requests[3].resolve(
        Response.json({ datasheet: { ai_description: longDescription } }),
      ),
    )
    expect(longDescription.length).toBeGreaterThan(100)
    expect(getDescription()).toBe(
      `${longDescription.slice(0, 100).trimEnd()}...`,
    )
    const collapsedDescription = document.querySelector(
      '[role="button"][aria-expanded="false"]',
    )!
    await act(async () => {
      collapsedDescription.dispatchEvent(
        new dom.window.MouseEvent("click", { bubbles: true }),
      )
    })
    expect(getDescription()).toBe(longDescription)
    expect(document.querySelector('[role="button"]')).toBeNull()
    await act(async () => reactRoot.render(null))
    expect(requests.every((request) => request.signal.aborted)).toBe(true)
  } finally {
    await act(async () => reactRoot.unmount())
    restore()
  }
})
