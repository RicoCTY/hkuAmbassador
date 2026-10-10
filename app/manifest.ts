import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "HKU Campus Avatar",
    short_name: "HKU Guide",
    description: "A talking campus guide for the University of Hong Kong.",
    start_url: "/en",
    display: "standalone",
    background_color: "#071510",
    theme_color: "#0e3b2e",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
