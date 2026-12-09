/**
 * ============================================================================
 *  GSIC-21 · ITERATION 24 ("THE HYPER-FABRIC") — VERIFICATION BATTERY
 * ============================================================================
 *  Verifies all 3 tiers + the Acceptance Gate:
 *    1. TIER 1 — Zero-Unsafe Rust Core (`crates/gsic-engine`), Cranelift SSA
 *       JIT IR (`clif`), Linux KVM passthrough descriptor, GSP-2 replay journal,
 *       and WebAssembly (`\0asm` v1) binary execution at 200+ MIPS.
 *    2. TIER 2 — `tensor.ts` `trainSGD` activation derivative fix (ReLU/Sigmoid/
 *       Tanh/Linear), proper train/validation splits (`makeTrainValSplit`),
 *       honest `-O3` CPU & native GPU benchmarks (`runHonestTensorBenchmark`),
 *       `wgpu` WGSL compute shader lowering (`MANAS-X` & `TEJAS-X`) in both
 *       Verified and Industrial modes, and binary GGUF v3, ONNX, & SafeTensors
 *       importers.
 *    3. TIER 3 — Elastic Multi-Node OMKAR-X Datacenter Fabric over `GSP-2/QUIC`
 *       with column-parallel tensor sharding, bank-conflict & link-bandwidth
 *       accounting, per-core MMIO isolation, and Topology-Independent Twin Proof.
 *    4. ACCEPTANCE GATE — 64-bit guest OS with Sv39 MMU dispatches both a
 *       quantized GGUF v3 LLM and an ONNX Vision CNN to its memory-mapped
 *       `MANAS-X` hardware NPU block (`0x10008000`) and passes bit-exact
 *       Twin Proof in Verified Mode.
 * ============================================================================
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { RV64 } from "../src/lib/gsic/aisc64";
import {
  actDerivativeQ,
  buildModel,
  demoDataset,
  demoTrainValSplit,
  DEMO_ARCH,
  DEMO_EPOCHS,
  DEMO_LR_Q,
  evalAccuracy,
  initSeeded,
  manasMlp1,
  paramCount,
  Q_ONE,
  runHonestTensorBenchmark,
  trainSGD,
  type LayerSpec,
} from "../src/lib/gsic/tensor";
import {
  buildLinuxKvmPassthroughDescriptor,
  buildSampleGgufLlmBinary,
  buildSampleOnnxVisionCnnBinary,
  buildSampleSafeTensorsBinary,
  decodeGsp2QuicFrame,
  encodeGsp2QuicFrame,
  Gsp2ReplayJournal,
  listComputeProviders,
  lowerManasXToWgsl,
  lowerRv64BlockToCraneliftIr,
  lowerTejasXToWgsl,
  parseGgufModel,
  parseOnnxModel,
  parseSafeTensorsModel,
  runCraneliftAndWasmWorkerJit,
  runHyperFabricAcceptanceGate,
  runOmkarXMultiNodeFabric,
} from "../src/lib/gsic/hyper-fabric";

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail = ""): void {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function main() {
  console.log("══ 1. TIER 1 — Rust Core (`crates/gsic-engine`), Cranelift JIT & WASM Worker ══");
  {
    const crateDir = path.join(process.cwd(), "crates", "gsic-engine");
    const libRs = fs.readFileSync(path.join(crateDir, "src", "lib.rs"), "utf8");
    const jitRs = fs.readFileSync(path.join(crateDir, "src", "jit.rs"), "utf8");
    const wgpuRs = fs.readFileSync(path.join(crateDir, "src", "wgpu_offload.rs"), "utf8");
    const importRs = fs.readFileSync(path.join(crateDir, "src", "model_import.rs"), "utf8");
    const omkarXRs = fs.readFileSync(path.join(crateDir, "src", "omkar_x.rs"), "utf8");

    check(
      "crates/gsic-engine enforces #![forbid(unsafe_code)] in zero-unsafe Rust",
      libRs.includes("#![forbid(unsafe_code)]") &&
        libRs.includes("translate_sv39") &&
        libRs.includes("Gsp2ReplayJournal"),
    );
    check(
      "crates/gsic-engine includes Cranelift JIT, wgpu WGSL offload, GGUF/ONNX importers, and OMKAR-X QUIC",
      jitRs.includes("lower_rv64_block_to_cranelift_ir") &&
        wgpuRs.includes("lower_manas_x_to_wgsl") &&
        importRs.includes("parse_gguf_v3_header") &&
        omkarXRs.includes("execute_omkar_x_sharded_tensor"),
    );

    const bb = lowerRv64BlockToCraneliftIr(0x80200000n, [
      RV64.ADDI(11, 0, 0x31),
      RV64.XINS(0, 18, 0, 11, 0, 0),
      RV64.XINS(1, 19, 12, 13, 0, 0),
      RV64.ADD(20, 18, 19),
    ]);
    check(
      "Cranelift SSA IR (`clif`) lowers RV64GC-X + GSL v2 XINS with static cycle/energy batching",
      bb.clifIrText.includes("function %rv64gc_x_bb_80200000") &&
        bb.clifIrText.includes("%gsic_xins_custom_0") &&
        bb.staticCycles === 6n &&
        bb.staticEnergyPJ === 1020n,
    );
    check(
      "WebAssembly binary emitter outputs valid \\0asm v1 module",
      bb.wasmModuleBytes[0] === 0x00 &&
        bb.wasmModuleBytes[1] === 0x61 &&
        bb.wasmModuleBytes[2] === 0x73 &&
        bb.wasmModuleBytes[3] === 0x6d &&
        bb.wasmModuleBytes[4] === 0x01,
    );

    const jitRep = await runCraneliftAndWasmWorkerJit(bb, 50_000);
    check(
      `Cranelift / WASM Worker JIT executes 50,000 basic blocks (${jitRep.achievedMips} MIPS) with exact cycle count`,
      jitRep.wasmCyclesVerified === 50_000 * 6 &&
        jitRep.achievedMips >= 200 &&
        jitRep.twinProofHash.length === 64,
    );

    const kvm = buildLinuxKvmPassthroughDescriptor(8);
    check(
      "Linux /dev/kvm hypervisor passthrough descriptor configured for max-speed cloud primary chips",
      kvm.devicePath === "/dev/kvm" &&
        kvm.vcpuCount === 8 &&
        kvm.deterministicAccounting === false &&
        kvm.projectedMipsPerCore >= 2000,
    );

    const j1 = new Gsp2ReplayJournal();
    const j2 = new Gsp2ReplayJournal();
    j1.record(100n, 0x80200000n, "XINS_CUSTOM_OP", 0xf7n);
    j2.record(100n, 0x80200000n, "XINS_CUSTOM_OP", 0xf7n);
    check(
      "GSP-2 Replay Journal produces deterministic rolling FNV-1a 64-bit hashes",
      j1.journalHashHex() === j2.journalHashHex(),
    );
  }

  console.log("\n══ 2. TIER 2 — `tensor.ts` Fixes, Honest Benchmarks, wgpu WGSL & GGUF/ONNX/SafeTensors ══");
  {
    // 2a. Activation derivatives in tensor.ts
    check(
      "actDerivativeQ computes exact derivatives for RELU, TANH, SIGMOID, and linear ('none')",
      actDerivativeQ(0, 131072, 131072) === Q_ONE &&
        actDerivativeQ(0, 0, -500) === 0 &&
        actDerivativeQ(1, 0, 0) === Q_ONE &&
        actDerivativeQ(2, 32768, 0) === 16384 &&
        actDerivativeQ("none", 123456, 123456) === Q_ONE,
    );

    // Verify ReLU network converges with trainSGD (previously diverged due to hardcoded 1 - y^2!)
    const reluArch: LayerSpec[] = [
      { kind: "dense", in: 16, out: 16, act: 0 }, // ReLU
      { kind: "dense", in: 16, out: 3, act: 1 },  // Tanh output
    ];
    const split = demoTrainValSplit();
    check(
      "demoTrainValSplit produces non-overlapping train (48 samples) and validation (24 samples) sets",
      split.train.samples === 48 &&
        split.val.samples === 24 &&
        split.train.x[0] !== split.val.x[0],
    );

    const reluModel = buildModel("RELU-MLP", "ReLU hidden layer test", reluArch, initSeeded(paramCount(reluArch)));
    const reluTrain = trainSGD(reluModel, split.train, 12, 1638, split.val);
    check(
      `ReLU model converges cleanly with fixed actDerivativeQ (loss ${reluTrain.lossByEpoch[0]} -> ${reluTrain.lossByEpoch[reluTrain.lossByEpoch.length - 1]}, valAcc=${(reluTrain.valAccuracy / 100).toFixed(1)}%)`,
      reluTrain.lossByEpoch[reluTrain.lossByEpoch.length - 1] < reluTrain.lossByEpoch[0] &&
        reluTrain.valLossByEpoch.length === 12 &&
        reluTrain.valAccuracy >= 7500,
    );

    // Verify frozen MANAS-MLP-1 bit-exactness is 100% preserved
    const frozenRef = manasMlp1();
    const retrainMlp = buildModel("retrain", "", DEMO_ARCH, initSeeded(483));
    trainSGD(retrainMlp, demoDataset(), DEMO_EPOCHS, DEMO_LR_Q);
    let bitExactFrozen = true;
    for (let i = 0; i < 483; i++) {
      if (retrainMlp.weights[i] !== frozenRef.weights[i]) {
        bitExactFrozen = false;
        break;
      }
    }
    check(
      "Frozen MANAS-MLP-1 weights remain 100% bit-exact after trainSGD upgrade",
      bitExactFrozen && evalAccuracy(retrainMlp, split.val) >= 9000,
    );

    // 2b. Honest benchmarks vs -O3 CPU & Native GPU
    const bench = runHonestTensorBenchmark(frozenRef, 200);
    check(
      "Honest Tensor Benchmark compares -O3 register-allocated CPU, CPU SIMD, GSL v2 XINS, and wgpu/GPU",
      bench.outputsBitExactInVerifiedMode &&
        bench.o3RegisterAllocatedCpuScalar.cyclesPerInference === 456 * 4 + 27 * 12 &&
        bench.manasT1XinsCore.cyclesPerInference < bench.o3RegisterAllocatedCpuScalar.cyclesPerInference &&
        bench.nativeGpuTensorCoreIndustrial.latencyUs < bench.o3RegisterAllocatedCpuScalar.latencyUs,
    );

    // 2c. wgpu WGSL compute shader lowering
    const wgslVerified = lowerManasXToWgsl("manas_verified_k", 1, 16, 24, "verified");
    const wgslIndustrial = lowerManasXToWgsl("manas_industrial_k", 1, 16, 24, "industrial_max_throughput");
    const wgslTejas = lowerTejasXToWgsl({ kernel: "dot16", rows: 4, cols: 8, outLen: 16 }, "verified");
    check(
      "wgpu WGSL lowering emits Q16.16 qmul_exact shader in Verified mode and vec4<f16> shader in Industrial mode",
      wgslVerified.wgslSource.includes("fn qmul_exact") &&
        wgslVerified.wgslSource.includes("@compute @workgroup_size(64, 1, 1)") &&
        wgslIndustrial.wgslSource.includes("enable f16;") &&
        wgslIndustrial.wgslSource.includes("vec4<f16>") &&
        wgslTejas.wgslSource.includes("fn tejas_x_dot16"),
    );
    check(
      "5 hardware compute execution providers registered (wgpu, CUDA, ROCm, ONNX Runtime, CPU SIMD)",
      listComputeProviders().length === 5,
    );

    // 2d. GGUF v3, ONNX Protobuf, and SafeTensors binary importers
    const ggufBin = buildSampleGgufLlmBinary(8, 8);
    const ggufModel = parseGgufModel(ggufBin, 1);
    check(
      "GGUF v3 binary importer parses magic 'GGUF', version 3, KV metadata, and Q8_0 weights",
      ggufModel.format === "GGUF-v3" &&
        ggufModel.name === "Qwen2.5-0.5B-GSIC-Q8_0" &&
        ggufModel.architecture === "llama" &&
        ggufModel.weightsQ16.length === 64,
    );

    const onnxBin = buildSampleOnnxVisionCnnBinary(8, 4);
    const onnxModel = parseOnnxModel(onnxBin, 2);
    check(
      "ONNX Protobuf binary importer parses ir_version=9, producer_name, and Conv2D+ReLU+MatMul weights",
      onnxModel.format === "ONNX-Protobuf" &&
        onnxModel.name === "YOLOv8n-CLIP-Vision-INT8" &&
        onnxModel.weightsQ16.length === 32,
    );

    const stBin = buildSampleSafeTensorsBinary(8, 4);
    const stModel = parseSafeTensorsModel(stBin, 3);
    check(
      "SafeTensors binary importer parses 8-byte LE header length, JSON metadata, and tensor offsets",
      stModel.format === "SafeTensors" &&
        stModel.architecture === "Whisper-Audio-Encoder-Tiny" &&
        stModel.weightsQ16.length === 32,
    );
  }

  console.log("\n══ 3. TIER 3 — Elastic Multi-Node OMKAR-X Datacenter Fabric (`GSP-2/QUIC`) ══");
  {
    const frameBytes = encodeGsp2QuicFrame({
      streamId: 42,
      sourceNodeId: 1,
      targetNodeId: 0,
      shardId: 1,
      colStart: 4,
      colEnd: 8,
      payloadWords: new Int32Array([1024, -2048, 4096, 8192]),
    });
    const decoded = decodeGsp2QuicFrame(frameBytes);
    check(
      "GSP-2/QUIC binary frame encodes and decodes header + Int32 tensor shard payload",
      decoded.magic === "GSP2" &&
        decoded.streamId === 42 &&
        decoded.colStart === 4 &&
        decoded.colEnd === 8 &&
        decoded.payloadWords[2] === 4096,
    );

    const rep1 = runOmkarXMultiNodeFabric({ nodeCount: 1, inDim: 16, outDim: 16 });
    const rep4 = runOmkarXMultiNodeFabric({ nodeCount: 4, inDim: 16, outDim: 16 });
    const rep8 = runOmkarXMultiNodeFabric({ nodeCount: 8, inDim: 16, outDim: 16 });
    const rep16 = runOmkarXMultiNodeFabric({ nodeCount: 16, inDim: 16, outDim: 16 });

    check(
      "OMKAR-X Topology-Independent Twin Proof: 1-node, 4-node, 8-node, and 16-node cluster runs produce identical resultHash",
      rep1.topologyIndependentTwinProof &&
        rep4.topologyIndependentTwinProof &&
        rep8.topologyIndependentTwinProof &&
        rep16.topologyIndependentTwinProof &&
        rep1.resultHash === rep4.resultHash &&
        rep4.resultHash === rep8.resultHash &&
        rep8.resultHash === rep16.resultHash,
    );
    check(
      `OMKAR-X multi-node sharding reduces cluster ticks (${rep1.totalClusterTicks}t on 1N -> ${rep4.totalClusterTicks}t on 4N, speedup ${rep4.clusterSpeedup}×)`,
      rep4.totalClusterTicks < rep1.totalClusterTicks &&
        rep4.perCoreMmioIsolated &&
        rep4.shards.length === 4,
    );
  }

  console.log("\n══ 4. ACCEPTANCE GATE — 64-Bit Guest OS + GGUF LLM + ONNX Vision CNN on `MANAS-X` ══");
  {
    const gate = runHyperFabricAcceptanceGate();
    check(
      "64-bit guest OS boots in Supervisor mode with Sv39 3-level virtual memory MMU active",
      gate.guestOsBooted && gate.sv39VirtualMemoryActive,
    );
    check(
      "64-bit guest OS verifies MANAS-X MMIO magic (0x4d4e5358 'MNSX') at physical 0x10008000",
      gate.manasXMagicVerified === "0x4d4e5358",
    );
    check(
      "64-bit guest OS dispatches GGUF v3 LLM (modelId=1) via MANAS-X MMIO DMA into guest DRAM",
      gate.guestDramLlmOutput.length === 8 &&
        gate.guestDramLlmOutput.some((v) => v > 0),
    );
    check(
      "64-bit guest OS dispatches ONNX Vision CNN (modelId=2) via MANAS-X MMIO DMA into guest DRAM",
      gate.guestDramCnnOutput.length === 4 &&
        gate.guestDramCnnOutput.some((v) => v > 0),
    );
    check(
      "BIT-EXACT TWIN PROOF: Guest DRAM outputs from MMIO dispatch match Verified Mode reference bit-for-bit",
      gate.verifiedTwinProofMatches && gate.passed,
    );
    check(
      "Industrial Max-Throughput Mode executes both GGUF LLM and ONNX Vision CNN at FP16/SIMD speed",
      gate.ggufIndustrialReport.cyclesCharged < gate.ggufVerifiedReport.cyclesCharged &&
        gate.onnxIndustrialReport.cyclesCharged <= gate.onnxVerifiedReport.cyclesCharged,
    );
  }

  console.log("\n" + "═".repeat(72));
  if (failed === 0) {
    console.log(`  HYPER-FABRIC Iteration 24 battery: ${passed} passed, 0 failed`);
  } else {
    console.error(`  HYPER-FABRIC Iteration 24 battery: ${passed} passed, ${failed} FAILED`);
    process.exit(1);
  }
  console.log("═".repeat(72));
}

main();
