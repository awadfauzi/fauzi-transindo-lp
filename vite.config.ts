import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Render public routes once at build time. Keep the existing Vercel build independent.
const preview = process.env.FAUZI_TARGET === "cloudflare-preview";
const cloudflare = preview || process.env.FAUZI_TARGET === "cloudflare-site";
export default defineConfig({
  vite: {
    server: { host: "127.0.0.1" },
    preview: { host: "127.0.0.1" },
    ...(cloudflare && { build: { outDir: preview ? "dist/preview" : "dist/site" } }),
    define: {
      "import.meta.env.FAUZI_PREVIEW": JSON.stringify(preview),
      "import.meta.env.FAUZI_CF": JSON.stringify(cloudflare),
    },
  },
  tanstackStart: {
    server: { entry: "server" },
  },
  nitro: cloudflare ? false : { preset: "vercel" },
});
