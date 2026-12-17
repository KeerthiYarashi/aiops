import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8002",
      "/incidents": "http://127.0.0.1:8002",
      "/evaluations": "http://127.0.0.1:8002",
      "/health": "http://127.0.0.1:8002",
      "/ready": "http://127.0.0.1:8002"
    }
  }
});
