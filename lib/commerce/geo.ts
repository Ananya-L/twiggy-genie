export const CITIES = {
  Bengaluru: [12.9716, 77.5946], Mumbai: [19.076, 72.8777], Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867], Chennai: [13.0827, 80.2707], Pune: [18.5204, 73.8567],
} as const;
export type City = keyof typeof CITIES;

const SPELLINGS: Record<string, City> = { bangalore: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", madras: "Chennai", poona: "Pune" };

export function parseCity(input: string): City | undefined {
  const key = input.trim().toLowerCase();
  return (Object.keys(CITIES) as City[]).find((c) => c.toLowerCase() === key) ?? SPELLINGS[key];
}

type Point = { lat: number; lng: number };

export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const KM_PER_HOUR = 25;
export const etaMinutes = (prepMinutes: number, from: Point, to: Point) =>
  prepMinutes + Math.ceil((distanceKm(from, to) / KM_PER_HOUR) * 60);
