import { expect, test } from "bun:test"
import { cju } from "@tscircuit/circuit-json-util"
import type { CircuitJson } from "circuit-json"
import am3352Board from "../examples/am3352-dev-board-4layer-dogbone.circuit.json"
import { buildNetRegistry } from "../lib/utils/schematic-net-registry"

test("buildNetRegistry maps multi-unit schematic symbols to only their own ports' nets", () => {
  const circuit = am3352Board as CircuitJson
  const db = cju(circuit)
  const registry = buildNetRegistry(circuit)

  const u1Units = db.schematic_component
    .list()
    .filter((comp) => comp.source_component_id === "source_component_0")
  expect(u1Units).toHaveLength(21)

  const traceKeysBySourcePortId: Record<string, string[]> = {}
  for (const trace of db.source_trace.list()) {
    const netKey = trace.subcircuit_connectivity_map_key
    if (!netKey) continue
    for (const sourcePortId of trace.connected_source_port_ids) {
      const existing = traceKeysBySourcePortId[sourcePortId]
      if (existing) existing.push(netKey)
      else traceKeysBySourcePortId[sourcePortId] = [netKey]
    }
  }

  let populatedUnitCount = 0
  for (const unit of u1Units) {
    const expectedKeys = new Set<string>()
    for (const schPort of db.schematic_port.list()) {
      if (
        schPort.schematic_component_id !== unit.schematic_component_id ||
        !schPort.source_port_id
      ) {
        continue
      }
      for (const netKey of traceKeysBySourcePortId[schPort.source_port_id] ??
        []) {
        expectedKeys.add(netKey)
      }
    }
    if (expectedKeys.size > 0) populatedUnitCount++
    const actualKeys =
      registry.componentIdToKeys.get(unit.schematic_component_id) ??
      new Set<string>()
    expect([...actualKeys].sort()).toEqual([...expectedKeys].sort())
  }

  expect(populatedUnitCount).toBe(17)
})
