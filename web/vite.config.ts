import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// Where the API runs. The web app calls "/api" and "/ws" on its own address and
// Vite passes them on, so it also works from a phone on the same Wi-Fi.
const api = process.env.API_URL ?? "http://localhost:4000";
const proxy = {
  "/api": { target: api, changeOrigin: true },
  "/ws": { target: api, ws: true, changeOrigin: true },
};

/** Lists the built files, so the service worker can save all of them for offline use. */
const precacheList = (): Plugin => ({
  name: "precache-list",
  generateBundle(_options, bundle) {
    // Latin fonts only: the other alphabets load if a page ever needs them.
    const assets = Object.keys(bundle).filter((f) => !f.endsWith(".woff") && !/(vietnamese|-ext-)/.test(f));
    const files = ["/", "/favicon.svg", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];
    this.emitFile({
      type: "asset",
      fileName: "precache.json",
      source: JSON.stringify([...new Set([...files, ...assets.filter((f) => f !== "index.html").map((f) => `/${f}`)])]),
    });
  },
});

export default defineConfig({
  plugins: [react(), precacheList()],
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 5173, strictPort: true, proxy },
});
