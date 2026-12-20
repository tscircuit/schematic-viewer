import { describe, expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { colorMap } from "circuit-to-svg"
import { JSDOM } from "jsdom"
import { getAnalogSimulationBackgroundColor } from "../lib/utils/get-analog-simulation-background-color"
import {
  getPcbComponentAtElement,
  getSchematicComponentAtElement,
} from "../lib/utils/get-pcb-component-at-element"
import { getSchematicSearchResults } from "../lib/utils/get-schematic-search-results"
import { getSearchResultTransform } from "../lib/utils/get-search-result-transform"

describe("getAnalogSimulationBackgroundColor attribute and empty value guards", () => {
  test("ignores data-style and falls through empty background-color or fill declarations", () => {
    const svgWithDataStyle = `
      <svg data-style="background-color: #ff0000">
        <style>.background { fill: #112233; }</style>
      </svg>
    `
    expect(getAnalogSimulationBackgroundColor(svgWithDataStyle)).toBe("#112233")

    const svgWithEmptyBackground = `
      <svg style="background-color: ;">
        <style>.background { custom-fill: #ff0000; fill: #223344; }</style>
      </svg>
    `
    expect(getAnalogSimulationBackgroundColor(svgWithEmptyBackground)).toBe(
      "#223344",
    )

    const svgWithAllEmpty = `
      <svg style="background-color: ;">
        <style>.background { fill: ; }</style>
      </svg>
    `
    expect(getAnalogSimulationBackgroundColor(svgWithAllEmpty)).toBe(
      colorMap.schematic.background,
    )
  })
})

describe("getSchematicSearchResults blank labels and partial traces", () => {
  test("falls back past blank display_name/display_resistance and tolerates partial source_trace records", () => {
    const partialCircuit = [
      {
        type: "source_component",
        source_component_id: "src_r1",
        name: "R1",
        display_name: "   ",
        ftype: "simple_resistor",
        display_resistance: "",
      },
      {
        type: "schematic_component",
        schematic_component_id: "sch_r1",
        source_component_id: "src_r1",
        symbol_display_value: "10kΩ",
      },
      {
        type: "source_trace",
        source_trace_id: "trace_partial",
      },
      {
        type: "schematic_net_label",
        schematic_net_label_id: "nl_1",
        source_net_id: "net_vcc",
        text: "VCC",
      },
    ] as unknown as CircuitJson

    const componentResults = getSchematicSearchResults(partialCircuit, "R1")
    expect(componentResults).toHaveLength(1)
    expect(componentResults[0]?.label).toBe("R1")
    expect(componentResults[0]?.detail).toBe("Resistor · 10kΩ")

    const netResults = getSchematicSearchResults(partialCircuit, "VCC")
    expect(netResults).toHaveLength(1)
    expect(netResults[0]?.label).toBe("VCC")
  })
})

describe("getSearchResultTransform invalid scale guards", () => {
  test("keeps output finite and positive when projection scale or minimumScale is invalid", () => {
    const transform = getSearchResultTransform({
      containerRect: { left: 0, top: 0, width: 400, height: 300 },
      targetRect: { left: 90, top: 40, width: 20, height: 20 },
      visibleProjection: { a: -2, b: 0, c: 0, d: -2, e: 0, f: 0 },
      minimumScale: Number.NaN,
    })

    expect(Number.isFinite(transform.a)).toBe(true)
    expect(transform.a).toBeGreaterThan(0)
    expect(Number.isFinite(transform.e)).toBe(true)
    expect(Number.isFinite(transform.f)).toBe(true)
    // With fallback currentScale = 1, targetCenter = (100, 50) -> centered at (200, 150)
    expect(transform.e).toBe(100)
    expect(transform.f).toBe(100)
  })
})

describe("getSchematicComponentAtElement and getPcbComponentAtElement edge cases", () => {
  test("falls through empty data-schematic-component-id and guards missing source_component_id", () => {
    const dom = new JSDOM(`
      <svg>
        <g data-schematic-component-id="">
          <circle id="port-el" data-schematic-port-id="port_1" />
        </g>
        <g id="orphan-comp" data-schematic-component-id="sch_orphan" />
      </svg>
    `)

    const circuit = [
      {
        type: "schematic_component",
        schematic_component_id: "sch_1",
        source_component_id: "src_1",
      },
      {
        type: "schematic_port",
        schematic_port_id: "port_1",
        schematic_component_id: "sch_1",
      },
      {
        type: "schematic_component",
        schematic_component_id: "sch_orphan",
      },
      {
        type: "source_component",
        name: "GHOST",
      },
      {
        type: "pcb_component",
        pcb_component_id: "pcb_ghost",
      },
    ] as unknown as CircuitJson

    const portEl = dom.window.document.querySelector("#port-el")
    expect(
      getSchematicComponentAtElement(portEl, circuit)?.schematic_component_id,
    ).toBe("sch_1")

    const orphanEl = dom.window.document.querySelector("#orphan-comp")
    expect(getPcbComponentAtElement(orphanEl, circuit)).toBeUndefined()
  })
})
