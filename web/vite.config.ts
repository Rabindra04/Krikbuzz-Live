import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Where the API runs. The web app calls "/api" and "/ws" on its own address and
// Vite passes them on, so it also works from a phone on the same Wi-Fi.
const api = process.env.API_URL ?? "http://localhost:4000";
const proxy = {
  "/api": { target: api, changeOrigin: true },
  "/ws": { target: api, ws: true, changeOrigin: true },
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 5173, strictPort: true, proxy },
});
