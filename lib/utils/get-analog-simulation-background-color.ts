import { type ColorOverrides, colorMap } from "circuit-to-svg"

const getRootSvgBackgroundColor = (simulationSvg: string) => {
  const rootStyleMatch = simulationSvg.match(
    /<svg\b[^>]*\sstyle=(?:"([^"]*)"|'([^']*)')/i,
  )
  const rootStyle = rootStyleMatch?.[1] ?? rootStyleMatch?.[2]
  const color = rootStyle
    ?.match(/(?:^|;)\s*background-color\s*:\s*([^;]+)/i)?.[1]
    ?.trim()
  return color || undefined
}

const getGraphBackgroundColor = (simulationSvg: string) => {
  const color = simulationSvg
    .match(/\.background\s*\{[^}]*(?:^|[;{\s])fill\s*:\s*([^;}]+)/i)?.[1]
    ?.trim()
  return color || undefined
}

export const getAnalogSimulationBackgroundColor = (
  simulationSvg: string,
  colorOverrides?: ColorOverrides,
) =>
  getRootSvgBackgroundColor(simulationSvg) ??
  getGraphBackgroundColor(simulationSvg) ??
  colorOverrides?.schematic?.background ??
  colorMap.schematic.background
