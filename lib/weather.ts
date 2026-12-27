// Food ideas from the weather right now. Only the city's centre point is sent out, nothing about the person.
import { CITIES, type City } from "./commerce/geo";

type Meal = "morning" | "afternoon" | "evening" | "night" | "late night";
type Feel = "rainy" | "hot" | "cold" | "mild";

const mealAt = (hour: number): Meal =>
  hour >= 5 && hour < 11 ? "morning" : hour >= 11 && hour < 16 ? "afternoon" : hour >= 16 && hour < 19 ? "evening" : hour >= 19 && hour < 23 ? "night" : "late night";

/** The season in most of India, by month 1 to 12. */
const seasonOf = (month: number) => month >= 3 && month <= 6 ? "summer" : month >= 7 && month <= 9 ? "monsoon" : month === 10 ? "autumn" : "winter";

// Rain wins over temperature. Summer feels hot, and winter cold, a little sooner.
function feelOf(celsius: number, rainMm: number, season: string): Feel {
  if (rainMm > 0) return "rainy";
  if (celsius >= (season === "summer" ? 28 : 30)) return "hot";
  if (celsius <= (season === "winter" ? 22 : 20)) return "cold";
  return "mild";
}

const MEAL: Record<Meal, Record<Feel, string>> = {
  morning: { rainy: "A hot breakfast for a rainy morning", hot: "A light breakfast with something cold to drink", cold: "A hot breakfast", mild: "Breakfast under ₹200" },
  afternoon: { rainy: "A hot and spicy lunch", hot: "A light lunch with a cold drink", cold: "A warm lunch", mild: "Lunch under ₹300" },
  evening: { rainy: "Hot and spicy snacks with tea", hot: "Light snacks with a cold drink", cold: "Hot tea and snacks", mild: "Evening tea and snacks under ₹150" },
  night: { rainy: "A hot and spicy dinner", hot: "A light dinner", cold: "A warm dinner", mild: "Dinner under ₹400" },
  "late night": { rainy: "Something hot, quick to arrive", hot: "Something cold, quick to arrive", cold: "Something warm, quick to arrive", mild: "A late night bite under ₹250" },
};
const EXTRA: Record<Feel, string[]> = {
  rainy: ["A hot soup", "Something spicy and fried under ₹250"],
  hot: ["Something cold to drink under ₹150", "A cold dessert"],
  cold: ["Something warm and spicy", "A hot drink under ₹100"],
  mild: ["Something spicy under ₹300"],
};

export function ideasForWeather(celsius: number, rainMm: number, hour: number, month: number) {
  const meal = mealAt(hour), season = seasonOf(month), feel = feelOf(celsius, rainMm, season);
  const sky = `${feel[0].toUpperCase()}${feel.slice(1)} ${season} ${meal}`;
  return { sky, ideas: [MEAL[meal][feel], ...EXTRA[feel]] };
}

/** All six cities are on Indian time, whatever the server's clock says. */
export function indiaNow(at = new Date()) {
  const local = new Date(at.getTime() + 330 * 60_000);
  return { hour: local.getUTCHours(), month: local.getUTCMonth() + 1 };
}

export async function weatherFor(city: City) {
  const [lat, lng] = CITIES[city];
  try {
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation`,
      { signal: AbortSignal.timeout(3000), next: { revalidate: 1800 } } as RequestInit);
    const { current } = await response.json();
    const now = indiaNow();
    const celsius = Number(current.temperature_2m);
    if (!Number.isFinite(celsius)) return null;
    return { city, celsius: Math.round(celsius), ...ideasForWeather(celsius, Number(current.precipitation) || 0, now.hour, now.month) };
  } catch {
    return null; // No weather is not an error: the chat works without it.
  }
}
