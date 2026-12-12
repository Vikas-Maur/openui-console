#!/usr/bin/env node
// Re-vendors (or checks) the upstream OpenUI 1.0 conformance fixtures at the pinned commit.
//
//   node conformance/vendor.mjs          download spec/fixtures/1.0 + LICENSE, rewrite provenance.json
//   node conformance/vendor.mjs --check  download and compare with the vendored copy; exit 1 on drift
//
// No dependencies. Uses the public GitHub API (git trees) and raw.githubusercontent.com.
// Set GITHUB_TOKEN to raise the API rate limit.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = "thesysdev/openui";
// The "chore: version packages (#1818)" commit that set packages/lang-core to 1.3.0,
// the version installed here. spec/fixtures/1.0 was last changed in 06ecd41 (#1277).
const COMMIT = "fa0fc41323";
const FIXTURE_PREFIX = "spec/fixtures/1.0/";
const OUT = path.join(HERE, "fixtures", "1.0");

const check = process.argv.includes("--check");
const headers = { "User-Agent": "openui-conformance-vendor" };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function get(url, as = "text") {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return as === "json" ? res.json() : Buffer.from(await res.arrayBuffer());
}
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

const commit = await get(`https://api.github.com/repos/${REPO}/commits/${COMMIT}`, "json");
const sha = commit.sha;
const tree = await get(`https://api.github.com/repos/${REPO}/git/trees/${sha}?recursive=1`, "json");
if (tree.truncated) throw new Error("git tree truncated");
const blobs = tree.tree.filter((e) => e.type === "blob" && e.path.startsWith(FIXTURE_PREFIX));
const raw = (p) => get(`https://raw.githubusercontent.com/${REPO}/${sha}/${p}`);

const files = {};
const drift = [];
for (const b of blobs.sort((x, y) => x.path.localeCompare(y.path))) {
  const rel = b.path.slice(FIXTURE_PREFIX.length);
  const buf = await raw(b.path);
  files[rel] = { sha256: sha256(buf), gitBlob: b.sha };
  const local = path.join(OUT, rel);
  if (check) {
    if (!fs.existsSync(local) || sha256(fs.readFileSync(local)) !== files[rel].sha256) drift.push(rel);
  } else {
    fs.mkdirSync(path.dirname(local), { recursive: true });
    fs.writeFileSync(local, buf);
  }
}
const license = await raw("LICENSE");

if (check) {
  const vendored = JSON.parse(fs.readFileSync(path.join(HERE, "provenance.json"), "utf8"));
  const extra = Object.keys(vendored.files).filter((f) => !(f in files));
  if (vendored.commit !== sha) drift.push(`commit ${vendored.commit} != ${sha}`);
  if (sha256(fs.readFileSync(path.join(HERE, "LICENSE.openui"))) !== sha256(license))
    drift.push("LICENSE.openui");
  drift.push(...extra.map((f) => `extra ${f}`));
  console.log(drift.length ? `DRIFT:\n  ${drift.join("\n  ")}` : `OK: ${blobs.length} files match ${sha}`);
  process.exit(drift.length ? 1 : 0);
}

fs.writeFileSync(path.join(HERE, "LICENSE.openui"), license);
const provenance = {
  repository: `https://github.com/${REPO}`,
  commit: sha,
  commitDate: commit.commit.committer.date,
  commitMessage: commit.commit.message.split("\n")[0],
  source: FIXTURE_PREFIX,
  license: "MIT (Copyright (c) 2011-2024 Thesys Inc.), see LICENSE.openui",
  langCoreVersion: "1.3.0",
  referenceRunners: {
    program: "packages/lang-core/src/__tests__/conformance.test.ts",
    interactions: "packages/lang-core/src/runtime/renderer/__tests__/conformance.interactions.test.ts",
    headlessDriver: "packages/lang-core/src/runtime/renderer/__tests__/headless.ts",
  },
  files,
};
fs.writeFileSync(path.join(HERE, "provenance.json"), JSON.stringify(provenance, null, 2) + "\n");
console.log(`Vendored ${blobs.length} files from ${REPO}@${sha}`);
