// Double Duty — entry runner for make.fun
// Copies index.html (the self-contained game) into MAKEFUN_OUTPUT_DIR
// (default /output) and verifies the copy byte for byte with sha256.
// Node 22, standard library only. No network, no build step.
//
// The output directory itself is never deleted: only its previous
// contents are cleared, so a read-only parent mount (grader) cannot
// trip an EACCES on the directory itself.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ENTRY_FILE = "index.html";

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

// The game must stay a small single file: cap it well under the 1 MiB
// entry-file limit so a bloated build fails loudly here, not in grading.
const MAX_ENTRY_BYTES = 256 * 1024;

function checkSize(bytes) {
  if (bytes.length > MAX_ENTRY_BYTES) {
    throw new Error(
      `${ENTRY_FILE} is ${bytes.length} bytes, over the ${MAX_ENTRY_BYTES}-byte cap`
    );
  }
}

// Integrity check: the file must be a complete HTML document carrying
// the bundled word list — a truncated or wrong file fails here, before
// any copy is attempted.
function checkIntegrity(bytes) {
  const text = bytes.toString("utf8");
  if (!text.startsWith("<!doctype html>")) {
    throw new Error(`${ENTRY_FILE} does not start with <!doctype html>`);
  }
  if (!text.includes("const WORDS = [")) {
    throw new Error(`${ENTRY_FILE} is missing the bundled WORDS list`);
  }
  if (!text.trimEnd().endsWith("</html>")) {
    throw new Error(`${ENTRY_FILE} does not end with </html>`);
  }
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const source = join(here, ENTRY_FILE);
  const sourceBytes = readFileSync(source);
  checkSize(sourceBytes);
  checkIntegrity(sourceBytes);
  const sourceHash = sha256(sourceBytes);

  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  mkdirSync(outDir, { recursive: true });
  // Clear only the contents of the output dir, never the dir itself.
  for (const name of readdirSync(outDir)) {
    rmSync(join(outDir, name), { recursive: true, force: true });
  }

  const dest = join(outDir, ENTRY_FILE);
  copyFileSync(source, dest);
  const copiedBytes = readFileSync(dest);
  const copiedHash = sha256(copiedBytes);
  if (copiedHash !== sourceHash) {
    throw new Error(`sha256 mismatch after copy: ${copiedHash} != ${sourceHash}`);
  }
  const size = statSync(dest).size;
  console.log(`copied ${ENTRY_FILE} (${size} bytes) -> ${dest} sha256=${copiedHash}`);
}

main();
