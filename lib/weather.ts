// Food ideas from the weather right now. Only the city's centre point is sent out, nothing about the person.
import { CITIES, type City } from "./commerce/geo";

export function ideasForWeather(celsius: number, rainMm: number) {
  if (rainMm > 0) return { sky: "Raining", ideas: ["A hot soup for the rain", "Something spicy and fried under ₹250"] };
  if (celsius >= 30) return { sky: "Hot", ideas: ["Something cold to drink under ₹150", "A light dessert"] };
  if (celsius <= 20) return { sky: "Cool", ideas: ["Something warm and spicy", "A hot drink under ₹100"] };
  return { sky: "Pleasant", ideas: ["A full meal under ₹300"] };
}

export async function weatherFor(city: City) {
  const [lat, lng] = CITIES[city];
  try {
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation`,
      { signal: AbortSignal.timeout(3000), next: { revalidate: 1800 } } as RequestInit);
    const { current } = await response.json();
    const celsius = Number(current.temperature_2m);
    if (!Number.isFinite(celsius)) return null;
    return { city, celsius: Math.round(celsius), ...ideasForWeather(celsius, Number(current.precipitation) || 0) };
  } catch {
    return null; // No weather is not an error: the chat works without it.
  }
}
