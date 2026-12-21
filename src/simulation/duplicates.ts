/**
 * Car numbers used by more than one car in the same race. Each car is still
 * simulated separately (cars are keyed by entry, never by number); this only
 * points the administrator at entry lists worth checking. Numbers are
 * compared as written, ignoring surrounding spaces; blank numbers are skipped.
 */
export function repeatedCarNumbers(cars: { carNumber: string | null; driverName: string }[]): { carNumber: string; drivers: string[] }[] {
  const by = new Map<string, string[]>();
  for (const c of cars) {
    const n = c.carNumber?.trim();
    if (!n) continue;
    by.set(n, [...(by.get(n) ?? []), c.driverName]);
  }
  return [...by.entries()].filter(([, d]) => d.length > 1).map(([carNumber, drivers]) => ({ carNumber, drivers }));
}

export function describeRepeated(list: { carNumber: string; drivers: string[] }[]): string {
  return list.map((r) => `#${r.carNumber} (${r.drivers.join(", ")})`).join("; ");
}
