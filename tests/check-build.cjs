// SPDX-License-Identifier: GPL-3.0-or-later
// Run from a nested plugin checkout after building Discord Desktop with --dev.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const plugin = path.resolve(__dirname, "..");
const root = path.resolve(plugin, "../../..");
const dist = path.join(root, "dist");
const read = file => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");

assert.equal(
  path.relative(root, plugin).split(path.sep).join("/"),
  "src/userplugins/voiceRecovery.discordDesktop",
  "Install the repository directly in Vencord/src/userplugins/voiceRecovery.discordDesktop",
);
const renderer = read(path.join(dist, "renderer.js"));
const map = JSON.parse(read(path.join(dist, "renderer.js.map")));

for (const file of ["src/userplugins/voiceRecovery.discordDesktop/index.ts", "src/plugins/disableCallIdle/index.ts"]) {
  const source = path.join(root, file);
  const positions = map.sources.flatMap((name, i) => path.resolve(dist, name) === source ? [i] : []);
  assert.equal(positions.length, 1, `Expected one copy of ${file} in the desktop build`);
  const compiled = map.sourcesContent[positions[0]]?.replace(/\r\n/g, "\n");
  assert.ok(compiled === read(source), `Source changed since the last build of ${file}. Rebuild with --dev.`);
}

for (const marker of ["Server voice recovery ready with unlimited retries", "DisableCallIdle", "handleIdleUpdate(){return;"]) {
  assert.ok(renderer.includes(marker), `Missing desktop build marker: ${marker}. Check the Vencord revision.`);
}
console.log("Desktop build matches both plugin sources and includes the idle patch. Check activation in Discord separately.");
