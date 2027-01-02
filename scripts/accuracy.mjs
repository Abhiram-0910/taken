#!/usr/bin/env node
/**
 * scripts/accuracy.mjs  — Slice 3A accuracy benchmark
 *
 * Usage:  node scripts/accuracy.mjs <base_url>
 * e.g.:   node scripts/accuracy.mjs https://taken-ochre.vercel.app
 *
 * Node 20, no external dependencies.
 * Sleeps 1.5 s between every API call.
 * Generates 3 fresh random tkq+12-digit names per run.
 * Instagram is excluded from scoring (always manual_check_required by A2 logic).
 * exit 0 = all pass, exit 1 = any mismatch.
 */

import { setTimeout as sleep } from "node:timers/promises";

const baseUrl = process.argv[2];
if (!baseUrl) {
  console.error("Usage: node scripts/accuracy.mjs <base_url>");
  process.exit(2);
}

// ── helpers ──────────────────────────────────────────────────────────────────

function randomTkq() {
  const digits = Array.from({ length: 12 }, () =>
    Math.floor(Math.random() * 10)
  ).join("");
  return `tkq${digits}`;
}

async function fetchJson(url, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: { connection: "close" } });
      return await res.json();
    } catch (err) {
      if (attempt === retries) throw err;
      await sleep(1500);
    }
  }
}

async function call(endpoint, name) {
  const url = `${baseUrl}/api/check/${endpoint}?name=${encodeURIComponent(name)}`;
  const data = await fetchJson(url);
  await sleep(1500);
  return data;
}

// ── test matrix ──────────────────────────────────────────────────────────────

const TAKEN_NAMES = ["google", "stripe", "netflix"];
const FREE_NAMES = [randomTkq(), randomTkq(), randomTkq()];

console.log(`\nBase URL : ${baseUrl}`);
console.log(`Taken    : ${TAKEN_NAMES.join(", ")}`);
console.log(`Free     : ${FREE_NAMES.join(", ")}`);
console.log("");

/**
 * Each check returns { name, platform, expected, got, ok }
 * "got" is the raw status from the endpoint.
 *
 * For social we look at per-platform statuses inside details.social[].
 * For domains we look at the .com TLD status.
 * For github/appstore/playstore we look at top-level status.
 * Instagram is skipped entirely.
 */

const rows = [];

function row(name, platform, expected, got) {
  const ok = got === expected;
  rows.push({ name, platform, expected, got, ok });
}

// ── TAKEN names ──────────────────────────────────────────────────────────────

for (const name of TAKEN_NAMES) {
  console.log(`Checking taken: ${name} …`);

  // domains — .com must be "taken"
  const domains = await call("domains", name);
  const comDomain = domains.details?.domains?.find((d) => d.tld === "com");
  row(name, "domains/.com", "taken", comDomain?.status ?? "MISSING");

  // social — github must be "taken"; x is "manual_check_required" (deliberate slice 4A change, instagram excluded)
  const social = await call("social", name);
  const socialItems = social.details?.social ?? [];
  const ghSocial = socialItems.find((p) => p.platform === "github");
  const xSocial = socialItems.find((p) => p.platform === "x");
  row(name, "social/github", "taken", ghSocial?.status ?? "MISSING");
  row(name, "social/x", "manual_check_required", xSocial?.status ?? "MISSING");

  // appstore — overall status must be "taken"
  const appstore = await call("appstore", name);
  row(name, "appstore", "taken", appstore.status ?? "MISSING");

  // playstore — overall status must be "taken"
  const playstore = await call("playstore", name);
  row(name, "playstore", "taken", playstore.status ?? "MISSING");
}

// ── FREE names ───────────────────────────────────────────────────────────────

for (const name of FREE_NAMES) {
  console.log(`Checking free:  ${name} …`);

  // domains — all 4 TLDs must be "available"
  const domains = await call("domains", name);
  const domainItems = domains.details?.domains ?? [];
  for (const tld of ["com", "io", "ai", "co"]) {
    const item = domainItems.find((d) => d.tld === tld);
    row(name, `domains/.${tld}`, "available", item?.status ?? "MISSING");
  }

  // github — overall status must be "available"
  const github = await call("github", name);
  row(name, "github", "available", github.status ?? "MISSING");

  // social/x — must be "manual_check_required" (deliberate slice 4A change; no longer auto-probed)
  const social = await call("social", name);
  const socialItems = social.details?.social ?? [];
  const xSocial = socialItems.find((p) => p.platform === "x");
  row(name, "social/x", "manual_check_required", xSocial?.status ?? "MISSING");

  // appstore — overall status must be "available"
  const appstore = await call("appstore", name);
  row(name, "appstore", "available", appstore.status ?? "MISSING");

  // playstore — overall status must be "available"
  const playstore = await call("playstore", name);
  row(name, "playstore", "available", playstore.status ?? "MISSING");
}

// ── print table ──────────────────────────────────────────────────────────────

console.log("\n");
const COL = { name: 22, platform: 20, expected: 12, got: 15, ok: 6 };
const header = [
  "name".padEnd(COL.name),
  "platform".padEnd(COL.platform),
  "expected".padEnd(COL.expected),
  "got".padEnd(COL.got),
  "ok",
].join("  ");
console.log(header);
console.log("─".repeat(header.length));

for (const r of rows) {
  const icon = r.ok ? "✓" : "✗";
  console.log(
    [
      r.name.padEnd(COL.name),
      r.platform.padEnd(COL.platform),
      r.expected.padEnd(COL.expected),
      r.got.padEnd(COL.got),
      icon,
    ].join("  ")
  );
}

const total = rows.length;
const passed = rows.filter((r) => r.ok).length;
const failed = total - passed;

console.log("─".repeat(header.length));
console.log(`\nTotal: ${total}  Passed: ${passed}  Failed: ${failed}`);

if (failed > 0) {
  console.log("\nMISMATCHES (findings — do not change expected values):");
  for (const r of rows.filter((r) => !r.ok)) {
    console.log(`  [${r.name}] ${r.platform}: expected="${r.expected}" got="${r.got}"`);
  }
  process.exit(1);
}

process.exit(0);
