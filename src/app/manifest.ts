import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ExlAthena Invoice",
    short_name: "ExlAthena",
    description: "Multi-company GST invoicing SaaS for Indian service businesses",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#0A2540",
    theme_color: "#0A2540",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon-192.svg",
        sizes: "192x192",
        type: "image/svg+xml",
        purpose: "any"
      },
      {
        src: "/icon-512.svg",
        sizes: "512x512",
        type: "image/svg+xml",
        purpose: "maskable"
      }
    ]
  };
}
