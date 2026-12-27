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

export function speak(text: string) {
  window.speechSynthesis?.cancel();
  const words = new SpeechSynthesisUtterance(text.replaceAll("₹", "rupees ").replace(/\bRs\b/g, "rupees"));
  words.lang = "en-IN";
  window.speechSynthesis?.speak(words);
}
