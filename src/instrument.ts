// Instruments the demo may trade, one at a time. Pure data with no Node
// imports, so the dashboard uses the same pip sizes.
// A pip is ten ticks and worth 10 USD per lot for both instruments.
export const INSTRUMENTS = {
  EURUSD: {
    pip: 0.0001,
    digits: [4, 5],
    maxPrice: 10,
    // Entries are refused above this spread (pips).
    maxSpreadPips: 2.5,
    contract: 100000,
    name: "Euro / US Dollar",
  },
  XAUUSD: {
    pip: 0.1,
    digits: [2, 3],
    maxPrice: 100000,
    maxSpreadPips: 3.5,
    contract: 100,
    name: "Gold / US Dollar",
  },
} as const;
export type InstrumentName = keyof typeof INSTRUMENTS;
export const instrumentNames = Object.keys(INSTRUMENTS) as InstrumentName[];
// Broker symbols may carry a suffix, such as EURUSD.m.
export function baseSymbol(symbol: string): InstrumentName | null {
  const hit = instrumentNames.find((n) =>
    new RegExp("^" + n + "[\\w.-]{0,12}$").test(symbol),
  );
  return hit ?? null;
}
export function instrumentOf(symbol: string) {
  const name = baseSymbol(symbol);
  if (!name) throw Error("Unsupported instrument " + symbol);
  const i = INSTRUMENTS[name];
  return { ...i, symbol, base: name, perPip: 1 / i.pip, tick: i.pip / 10 };
}
// Pips between two prices of the given symbol.
export const pipsOf = (symbol: string, distance: number) =>
  distance / instrumentOf(symbol).pip;
