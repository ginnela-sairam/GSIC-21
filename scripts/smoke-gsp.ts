/**
 * Quick smoke test of the GSP-1 core runtime (before UI work).
 * Run: bun scripts/smoke-gsp.ts
 */
import { getSessionManager, resetManagerForTests, replayAttestation } from "../src/lib/gsic/gsp-server";
import { GSP_LIMITS } from "../src/lib/gsic/gsp";
import { PROGRAMS } from "../src/lib/gsic/programs";

const mgr = getSessionManager();

// 1. create a builtin pragati session with the Add2 program
const add2 = PROGRAMS.find((p) => p.id === "add2")!;
const s = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: add2.code, clockHz: 0 });
console.log("1. created:", s.id, s.chip, "state:", s.state);

// 2. run to halt
const r = mgr.run(s.id, "halt");
console.log("2. run:", r.state, "exit:", r.exitCode, "cycles:", r.cycle, "tx:", Buffer.from(r.tx).toString().trim());

// 3. pins + rx + replay
mgr.setPins(s.id, [{ pin: 3, value: 1 }]);
mgr.feedRx(s.id, Array.from("hello").map((c) => c.charCodeAt(0)));
const j = mgr.journal(s.id);
console.log("3. journal:", j.counts, "worldHash:", j.worldHash.slice(0, 16), "stateHash:", j.stateHash.slice(0, 16));

// 4. replay proof
const p = mgr.replay(s.id);
console.log("4. replay match:", p.match, "| live:", p.live.stateHash.slice(0, 12), "replay:", p.replay.stateHash.slice(0, 12));

// 5. independent replayAttestation (what the browser twin will call)
const att = replayAttestation(s.origin, j.events);
console.log("5. twin attestation:", att.stateHash.slice(0, 16), "match:", att.stateHash === j.stateHash);

// 6. determinism: fresh session, same ops → same hashes
const s2 = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: add2.code, clockHz: 0 });
mgr.run(s2.id, "halt");
mgr.setPins(s2.id, [{ pin: 3, value: 1 }]);
mgr.feedRx(s2.id, Array.from("hello").map((c) => c.charCodeAt(0)));
const j2 = mgr.journal(s2.id);
console.log("6. determinism:", j2.worldHash === j.worldHash, j2.stateHash === j.stateHash, "cycle:", j2.stateHash === j.stateHash);

// 7. errors
try { mgr.get("gsp-nope"); } catch (e: any) { console.log("7a. unknown session:", e.code); }
try { mgr.setPins(s.id, [{ pin: 99, value: 1 }]); } catch (e: any) { console.log("7b. bad pin:", e.code); }
try { mgr.run(s.id, "cycles", GSP_LIMITS.maxCyclesPerRun + 1); } catch (e: any) { console.log("7c. run budget:", e.code); }
try { mgr.create({ kind: "builtin", chipName: "", builtinId: "nope", gasm: "HALT 0", clockHz: 0 }); } catch (e: any) { console.log("7d. bad chip:", e.code); }
try { mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: "BOGUS R1", clockHz: 0 }); } catch (e: any) { console.log("7e. bad asm:", e.code); }

// 8. reset + export
const rs = mgr.reset(s.id);
console.log("8. reset state:", rs.state, "journalLen:", rs.journalLength);
const gsj = mgr.exportGsj(s.id);
console.log("   gsj format:", gsj.gsj.format, "events:", gsj.journal.length, "result.cycle:", gsj.result.cycle);

// 9. fault + GSP-E12
const s3 = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: "LDI R1, 5\nLD R2, R1, 0x7FFF\nHALT 0", clockHz: 0 });
mgr.run(s3.id, "halt");
const snap3 = mgr.snapshot(s3.id);
console.log("9. fault:", snap3.state, snap3.fault);
try { mgr.run(s3.id, "halt"); } catch (e: any) { console.log("   run-after-fault:", e.code); }

resetManagerForTests();
console.log("\nSMOKE OK");
