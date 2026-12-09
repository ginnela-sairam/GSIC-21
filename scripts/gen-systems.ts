/**
 * GSIC-21 · Generate the systems/ gallery from the canonical profile
 * definitions — the gallery can never drift from the code.
 */
import { mkdirSync, writeFileSync } from "fs";
import { SYSTEM_PROFILES, serializeProfile } from "../src/lib/gsic/profiles";

mkdirSync("systems", { recursive: true });
for (const p of SYSTEM_PROFILES) {
  writeFileSync(`systems/${p.id}.json`, serializeProfile(p));
  console.log(`✓ systems/${p.id}.json (${p.cores.length} cores)`);
}
console.log("systems/ gallery regenerated.");
