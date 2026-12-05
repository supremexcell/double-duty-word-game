// Double Duty v2 — hand-in program for make.fun's "Build a Word Game" bounty.
// The game lives in game/ (game/index.html, plain static files, no network)
// and its screenshots live in screenshots/ (3-4 PNG/JPEG, first by name is
// the cover). This program copies both into MAKEFUN_OUTPUT_DIR (the grader's
// /output) and writes /output/dossier.json with buildDossier from the
// vendored house library vendor/makefun-game.ts — the dossier is what the
// judge reads. Node 22.18+ (the grader runs Node 22.23.4), standard library
// only; the vendored library is the only import beyond node: builtins.
//
// The output directory itself is never deleted: only its previous contents
// are cleared, so a read-only parent mount (the grader's) cannot trip an
// EACCES on the directory itself (the NusaStat lesson, 26 Nov 2026).

import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier, DossierError } from "./vendor/makefun-game.ts";
import type { DossierCaps } from "./vendor/makefun-game.ts";

// Caps from the bounty gate (reference/gate.json in the kit): only
// text_max_bytes shapes the dossier's bytes; the rest refuse an entry the
// gate scorer would refuse, so a local run fails loudly here, not in grading.
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const INDEX_HTML_MAX_BYTES = 1024 * 1024;

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function fail(message: string): never {
  throw new Error(`main.ts: ${message}`);
}

// A screenshot is a whole PNG (89 50 4E 47 0D 0A 1A 0A) or JPEG (FF D8 FF).
function isImage(bytes: Buffer): boolean {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return (
    (bytes.length >= 8 && bytes.subarray(0, 8).equals(png)) ||
    (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
  );
}

// Every cap violation buildDossier would refuse in the copied output, one
// line each: buildDossier itself stops at its first refusal, so this walk
// is what a local run prints alongside it. It reads only directory
// listings and each screenshot's first 8 bytes.
function listRefusals(outDir: string): string[] {
  const found: string[] = [];
  const gameOut = join(outDir, "game");
  const shotsOut = join(outDir, "screenshots");
  const indexOut = join(gameOut, "index.html");
  if (!existsSync(gameOut)) {
    found.push("dossier: game/ is missing from the output");
  } else {
    if (!existsSync(indexOut)) found.push("dossier: game/index.html is missing");
    else if (readFileSync(indexOut).length > INDEX_HTML_MAX_BYTES) {
      found.push(`dossier cap: game/index.html is over the ${INDEX_HTML_MAX_BYTES}-byte cap`);
    }
    let entries = 0;
    let total = 0;
    const stack: string[] = [gameOut];
    while (stack.length > 0) {
      const dir = stack.pop()!;
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        entries++;
        const st = statSync(path);
        if (st.isDirectory()) stack.push(path);
        else total += st.size;
      }
    }
    if (entries > 993) found.push(`dossier cap: game/ has ${entries} files and directories (max 993)`);
    if (total > 50331648) found.push(`dossier cap: game/ files come to ${total} bytes (max 50331648)`);
  }
  if (!existsSync(shotsOut)) {
    found.push("dossier: screenshots/ is missing from the output");
  } else {
    const shots = readdirSync(shotsOut).filter((name) => !name.startsWith(".")).sort();
    if (shots.length === 0) found.push("dossier: screenshots/ holds no image");
    if (shots.length > 4) found.push(`dossier cap: screenshots/ has ${shots.length} files (max 4)`);
    for (const name of shots) {
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
        found.push(`dossier: screenshots/${name}: bad name`);
      }
      const bytes = readFileSync(join(shotsOut, name));
      if (bytes.length > 262144) {
        found.push(`dossier cap: screenshots/${name} is ${bytes.length} bytes (max 262144)`);
      }
      if (!isImage(bytes)) found.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG`);
    }
  }
  return found;
}

function main(): void {
  const here = dirname(fileURLToPath(import.meta.url));
  const gameDir = join(here, "game");
  const shotsDir = join(here, "screenshots");

  // Pre-checks: fail loudly before anything is copied.
  const indexPath = join(gameDir, "index.html");
  if (!existsSync(indexPath)) fail("game/index.html is missing");
  const indexBytes = readFileSync(indexPath);
  if (indexBytes.length > INDEX_HTML_MAX_BYTES) {
    fail(`game/index.html is ${indexBytes.length} bytes, over the ${INDEX_HTML_MAX_BYTES}-byte cap`);
  }
  if (!indexBytes.toString("utf8").startsWith("<!doctype html>")) {
    fail("game/index.html does not start with <!doctype html>");
  }
  if (!indexBytes.includes("const WORDS = [")) {
    fail("game/index.html is missing the bundled WORDS list");
  }
  if (!existsSync(shotsDir)) fail("screenshots/ is missing");
  const shots = readdirSync(shotsDir)
    .filter((name) => !name.startsWith("."))
    .sort();
  if (shots.length < 3 || shots.length > 4) {
    fail(`screenshots/ holds ${shots.length} images, need 3 or 4`);
  }
  for (const name of shots) {
    const bytes = readFileSync(join(shotsDir, name));
    if (bytes.length > 262144) fail(`screenshots/${name} is ${bytes.length} bytes, over the 256 KiB cap`);
    if (!isImage(bytes)) fail(`screenshots/${name} is neither a PNG nor a JPEG`);
  }

  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  mkdirSync(outDir, { recursive: true });
  // Clear only the contents of the output dir, never the dir itself.
  for (const name of readdirSync(outDir)) {
    rmSync(join(outDir, name), { recursive: true, force: true });
  }

  cpSync(gameDir, join(outDir, "game"), { recursive: true });
  cpSync(shotsDir, join(outDir, "screenshots"), { recursive: true });

  // buildDossier returns the dossier as bytes (Uint8Array), not a string:
  // write those bytes straight out, so multi-byte characters in the game
  // source survive byte for byte.
  let dossier: Uint8Array;
  try {
    dossier = buildDossier(outDir, CAPS);
  } catch (err) {
    if (err instanceof DossierError) {
      const refusals = listRefusals(outDir);
      console.error(
        [
          `main.ts: no dossier.json written: buildDossier refuses this entry (${refusals.length} reason${refusals.length === 1 ? "" : "s"}):`,
          ...refusals.map((line) => `  ${line}`),
          `(buildDossier stopped at the first it met: ${err.message})`,
        ].join("\n"),
      );
      process.exitCode = 1;
      return;
    }
    throw err;
  }
  writeFileSync(join(outDir, "dossier.json"), dossier);
  console.log(
    `handed in game/ (${indexBytes.length} bytes) + screenshots/ (${shots.length} images) -> ${outDir} dossier.json (${dossier.length} bytes) sha256=${sha256(dossier)}`,
  );
}

main();
