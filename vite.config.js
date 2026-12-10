import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const apiTarget = process.env.QUIZ_API_URL || "http://localhost:4000";

export default defineConfig({
  plugins: [react()],
  server: {
    // "::" accepts IPv6 localhost (::1) and IPv4. localhost resolves to ::1 first.
    host: "::",
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    proxy: { "/api": apiTarget },
  },
  preview: {
    host: "::",
    allowedHosts: true,
  },
});
