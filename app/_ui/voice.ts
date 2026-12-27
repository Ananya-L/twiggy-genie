import { useRef, useState } from "react";

// The browser's own speech engine. TypeScript has no types for it, so these are the few parts used.
type Recognition = {
  lang: string; start(): void; stop(): void;
  onresult: (event: { results: { [i: number]: { [i: number]: { transcript: string } } } }) => void;
  onend: () => void;
};
const engine = () => typeof window === "undefined" ? undefined
  : ((window as never as Record<string, new () => Recognition>).SpeechRecognition
    ?? (window as never as Record<string, new () => Recognition>).webkitSpeechRecognition);

export function useMic(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const current = useRef<Recognition>(undefined);

  function toggle() {
    hush(); // Stop reading first, so the mic does not hear our own voice.
    if (listening) return current.current?.stop();
    const Speech = engine();
    if (!Speech) return;
    const recognition = new Speech();
    recognition.lang = "en-IN";
    recognition.onresult = (event) => onText(event.results[0][0].transcript);
    recognition.onend = () => setListening(false);
    current.current = recognition;
    setListening(true);
    recognition.start();
  }

  return { supported: Boolean(engine()), listening, toggle };
}

export const hush = () => window.speechSynthesis?.cancel();

type Voice = { name: string; lang: string };

const HINGLISH = /[\u0900-\u097F]|\b(hai|hain|aap|aapka|aapke|kya|nahi|nahin|chahiye|karo|karun|karoon|mein|aur|liye|diya|gaya|khana|yeh|mujhe|abhi|kuch|wala)\b/i;

/** An Indian voice, Hindi first for Hinglish. Without this the browser reads with its default, often American. */
export function pickVoice<V extends Voice>(voices: V[], text: string) {
  const order = HINGLISH.test(text) ? ["hi-in", "en-in"] : ["en-in", "hi-in"];
  for (const lang of order) {
    const found = voices.filter((v) => v.lang.toLowerCase().replace("_", "-") === lang);
    // The network and "natural" voices are much clearer than the built-in ones.
    if (found.length) return found.find((v) => /natural|google|online/i.test(v.name)) ?? found[0];
  }
}

// Browsers load the voice list late, so ask for it once up front.
if (typeof window !== "undefined") window.speechSynthesis?.getVoices();

export function speak(text: string) {
  hush();
  const words = new SpeechSynthesisUtterance(text.replace(/[*_#`]/g, "").replaceAll("₹", "rupees ").replace(/\bRs\b/g, "rupees"));
  const voice = pickVoice(window.speechSynthesis?.getVoices() ?? [], text);
  if (voice) words.voice = voice;
  words.lang = voice?.lang ?? "en-IN";
  words.rate = 0.95;
  window.speechSynthesis?.speak(words);
}
