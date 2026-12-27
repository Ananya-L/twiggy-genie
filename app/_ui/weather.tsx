"use client";
import { useEffect, useState } from "react";
import { send } from "./api";

type Weather = { city: string; celsius: number; sky: string; ideas: string[] };

export function WeatherIdeas({ city, onPick }: { city: string; onPick: (text: string) => void }) {
  const [weather, setWeather] = useState<Weather | null>(null);
  useEffect(() => { send("/api/weather", "GET").then((d) => setWeather(d.weather)).catch(() => setWeather(null)); }, [city]);
  if (!weather) return null;
  return (
    <>
      <p className="note">{weather.sky} in {weather.city}, {weather.celsius}°C (<a href="https://open-meteo.com/">Open-Meteo</a>)</p>
      <div className="ideas">{weather.ideas.map((idea) => <button className="quiet" key={idea} onClick={() => onPick(idea)}>{idea}</button>)}</div>
    </>
  );
}
