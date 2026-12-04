export interface JlcPartAvailability {
  price: number | null
  stock: number | null
  currency?: string | null
}

const nonNegativeNumber = (value: unknown): number | null => {
  if (typeof value !== "number" && typeof value !== "string") return null
  if (typeof value === "string" && !value.trim()) return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
}

const getPrice = (value: unknown): number | null => {
  const number = nonNegativeNumber(value)
  if (number !== null) return number
  if (typeof value !== "string") return null
  try {
    const parsedTiers = JSON.parse(value)
    if (Array.isArray(parsedTiers)) {
      const sortedTiers = parsedTiers
        .map((tier) => ({
          quantity:
            nonNegativeNumber(tier?.qFrom) ??
            nonNegativeNumber(tier?.startAmount) ??
            0,
          price: nonNegativeNumber(tier?.price),
        }))
        .filter((tier) => tier.price !== null)
        .sort((a, b) => a.quantity - b.quantity)
      return sortedTiers[0]?.price ?? null
    }
  } catch {
    // Older catalog entries store quantity ranges as "1-9:0.02,10-99:0.01".
    const tiers = value
      .split(",")
      .map((tier) => {
        const [quantity, price] = tier.split(":")
        return {
          quantity: nonNegativeNumber(quantity?.split("-")[0]),
          price: nonNegativeNumber(price),
        }
      })
      .filter((tier) => tier.quantity !== null && tier.price !== null)
      .sort((a, b) => a.quantity! - b.quantity!)
    return tiers[0]?.price ?? null
  }
  return null
}

export const fetchJlcPartAvailability = async (
  partNumber: string,
  signal: AbortSignal,
  platformFetch: typeof fetch = fetch,
): Promise<JlcPartAvailability | null> => {
  const normalizedPartNumber = partNumber.trim()
  if (!normalizedPartNumber) return null
  const response = await platformFetch(
    `https://jlcsearch.tscircuit.com/api/search?q=${encodeURIComponent(normalizedPartNumber)}&limit=1`,
    { signal, cache: "no-store" },
  )
  if (!response.ok) throw new Error("JLC part lookup failed")
  const rawResponse = await response.json()
  if (!Array.isArray(rawResponse?.components)) return null
  const part = rawResponse.components.find(
    (component: { lcsc?: unknown } | null) =>
      component &&
      String(component.lcsc).trim().replace(/^c/i, "") ===
        normalizedPartNumber.replace(/^c/i, ""),
  )
  if (!part) return null
  return {
    price: nonNegativeNumber(part.price1) ?? getPrice(part.price),
    stock: nonNegativeNumber(part.stock),
  }
}
