/** Quick GSec smoke — run the samples, print the shield reports. */
import { runGsec, GSEC_SAMPLES } from "../src/lib/gsic/gsec";

for (const s of GSEC_SAMPLES) {
  console.log(`\n=== ${s.name} ===`);
  const r = runGsec(s.code);
  console.log("compiled:", r.compiled, "verdict:", r.verdict, "ok:", r.ok);
  if (!r.compiled) { console.log(JSON.stringify(r.errors, null, 2)); continue; }
  console.log("subject:", r.subjectLabel, "on", r.chipName);
  console.log("caps:", `in ${r.capabilities.inAllowed}/${r.capabilities.pinsInCount}`,
    `out ${r.capabilities.outAllowed}/${r.capabilities.pinsOutCount}`,
    `uart ${r.capabilities.uartAllowed ? "granted" : "denied"}`);
  if (r.identity) console.log("identity:", r.identity.name, r.identity.publicKeyHex.slice(0, 16) + "…");
  if (r.signing) console.log("signed:", r.signing.chipId, "sig", r.signing.signatureHex.slice(0, 16) + "…");
  if (r.verification) console.log("verify:", r.verification.verified ? "VERIFIED" : "REJECTED");
  if (r.sandbox.enabled) {
    console.log("sandbox:", r.sandbox.allowed.map((a) => a.name).join(", ") || "(none)",
      "| denied:", r.sandbox.denied.map((d) => d.name).join(", ") || "(none)",
      "| budgets:", r.sandbox.budgetCycles ?? "-", "cy /", r.sandbox.budgetEnergy ?? "-", "nJ");
  }
  console.log("run:", JSON.stringify(r.run));
  for (const v of r.violations) {
    console.log(`  VIOLATION ${v.mnemonic} @${v.pc} cycle ${v.cycle} [${v.rule}] ${v.detail} → ${v.action}`);
  }
  for (const a of r.audit) {
    console.log(`  #${a.seq} ${a.kind}${a.cycle !== null ? " @" + a.cycle : ""}: ${a.detail}`);
  }
}
