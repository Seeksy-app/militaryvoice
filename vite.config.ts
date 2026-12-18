import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [
    react(),
    // The build's commit in index.html (18 Dec): middleware.ts only puts a page's words into a copy of index.html from
    // its own deployment, so a copy fetched from the previous one mid-switch (its bundle gone) is never served.
    { name: "mv-build-stamp", transformIndexHtml: (html: string) => html.replace("</head>", `  <meta name="mv-build" content="${process.env.VERCEL_GIT_COMMIT_SHA ?? ""}" />\n  </head>`) },
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  // Absolute so nested routes (/host/dashboard, /event/x) load /assets/* correctly.
  base: "/",
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
