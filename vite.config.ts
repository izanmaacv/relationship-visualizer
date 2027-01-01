import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** 配信物にもMIT Licenseの著作権表示と許諾文を含める。 */
function notices(): Plugin {
  return {
    name: "notices",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "LICENSE", source: readFileSync("LICENSE", "utf8") });
    },
  };
}

export default defineConfig({
  plugins: [react(), notices()],
  worker: { format: "es" },
  build: { license: { fileName: "licenses.md" } },
});
