import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  base: "/Clay-scorekeeper/",
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: [
        "icons/apple-touch-icon.png",
        "icons/favicon-32.png",
        "icons/icon-192.png",
        "icons/icon-512.png",
        "tesseract/**",
      ],
      manifest: {
        name: "Clay Scorekeeper",
        short_name: "Clays",
        description: "Score sporting clays and 5-stand rounds from the range.",
        start_url: "/Clay-scorekeeper/",
        scope: "/Clay-scorekeeper/",
        display: "standalone",
        orientation: "portrait",
        background_color: "#f4f0e6",
        theme_color: "#1f2933",
        icons: [
          {
            src: "icons/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any maskable",
          },
          {
            src: "icons/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,svg,ico,webmanifest,wasm,gz}"],
        maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
        navigateFallback: "/Clay-scorekeeper/index.html",
      },
    }),
  ],
});
