import type { MetadataRoute } from "next";

// Lets a phone add Twiggy to the home screen.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Twiggy Genie", short_name: "Twiggy", description: "Order food safely by chat or from your own assistant",
    start_url: "/", display: "standalone", background_color: "#f2f5f1", theme_color: "#14614a",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
