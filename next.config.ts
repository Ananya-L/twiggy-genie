import type { NextConfig } from "next";

const config: NextConfig = {
  // The "Allow" button must never sit inside another site's frame.
  headers: async () => [{ source: "/oauth/authorize", headers: [{ key: "x-frame-options", value: "DENY" }] }],
};

export default config;
