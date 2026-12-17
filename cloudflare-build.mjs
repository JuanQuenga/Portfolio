import {
  readFileSync,
  writeFileSync,
  copyFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
const dir = ".output/server/";
const generated = JSON.parse(readFileSync(dir + "wrangler.json", "utf8"));
const config = {
  name: "juan-portfolio",
  workers_dev: false,
  preview_urls: false,
  routes: [
    {
      pattern: "www.juanquenga.com/*",
      zone_name: "juanquenga.com",
    },
    {
      pattern: "juanquenga.com/*",
      zone_name: "juanquenga.com",
    },
  ],
  main: "edge.mjs",
};
if (config.main) copyFileSync("cloudflare-entry.mjs", dir + config.main);
for (const file of readdirSync(".output/public", { recursive: true })) {
  if (file.endsWith(".map")) rmSync(".output/public/" + file);
}
writeFileSync(
  dir + "cloudflare.json",
  JSON.stringify(
    {
      ...generated,
      ...config,
      compatibility_flags: ["nodejs_compat"],
    },
    null,
    2,
  ),
);
