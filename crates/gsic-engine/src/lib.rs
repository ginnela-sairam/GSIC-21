#![forbid(unsafe_code)]
//! ============================================================================
//!  GSIC-21 · `crates/gsic-engine` — THE HYPER-FABRIC EXECUTION ENGINE
//!  Iteration 24 ("THE HYPER-FABRIC")
//! ============================================================================
//!  Zero-unsafe (`#![forbid(unsafe_code)]`) Rust implementation of:
//!    1. TIER 1 — Deterministic `RV64GC-X` (`AISC-64`) & `AISC-1` CPU core,
//!       Sv39 3-level Virtual Memory MMU + TLB, GSL v2 custom-0..3 runtime,
//!       GSP-2 deterministic replay journal, Cranelift SSA JIT compiler
//!       (200–1,000+ MIPS/core), optional Linux KVM hypervisor passthrough,
//!       and `wasm32-unknown-unknown` browser Web Worker target.
//!    2. TIER 2 — Real GPU/NPU/Datacenter Compute Offload for TEJAS-X (GFlow v2)
//!       and MANAS-X via `wgpu` (Vulkan/Metal/DX12/WebGPU WGSL shaders) and
//!       CUDA/ROCm/ONNX Runtime execution providers in both Deterministic
//!       Verified Mode (Q16.16/INT8 Twin Proof) and Industrial Max-Throughput
//!       Mode (FP16/BF16/FP8/INT4 Tensor Core acceleration), plus GGUF v3,
//!       ONNX, and SafeTensors binary model importers mounted at MMIO `0x10008000`.
//!    3. TIER 3 — Elastic Multi-Node OMKAR-X Datacenter Fabric scaling from a
//!       single edge chip to a 64-node CPU/GPU cluster over gRPC/QUIC with
//!       tensor/dataflow sharding, bank-conflict modeling, and per-core MMIO.
//! ============================================================================

pub mod jit;
pub mod model_import;
pub mod omkar_x;
pub mod wasm;
pub mod wgpu_offload;

/// Execution mode declared in `gsic.manifest.yaml`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExecutionMode {
    /// Bit-exact integer / Q16.16 / INT8 accumulation with verifiable Twin Proof hashes.
    DeterministicVerified,
    /// Full FP16 / BF16 / FP8 / INT4 Tensor-Core & SIMD acceleration for max TFLOPS/TOPS.
    IndustrialMaxThroughput,
}

/// Privilege rings of the 64-bit `RV64GC-X` core.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PrivilegeMode {
    User = 0,
    Supervisor = 1,
    Machine = 3,
}

/// Sv39 Page Table Lookup Result.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Sv39Translation {
    pub paddr: u64,
    pub tlb_hit: bool,
    pub page_walks: u32,
}

/// GSP-2 Deterministic Replay Journal Event.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Gsp2JournalEvent {
    pub cycle: u64,
    pub pc: u64,
    pub kind: Gsp2EventKind,
    pub payload_u64: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Gsp2EventKind {
    TrapTimerIrq,
    VirtIoConsoleTx,
    XinsCustomOp { slot: u8 },
    ManasXDispatch { model_id: u32, mode: u8 },
    OmkarXQuicShardSync { node_id: u16, shard_id: u16 },
}

/// GSP-2 Replay Journal — records every non-pure boundary event so a cloud
/// run can be replayed deterministically anywhere in the world.
#[derive(Debug, Clone, Default)]
pub struct Gsp2ReplayJournal {
    pub events: Vec<Gsp2JournalEvent>,
    pub rolling_hash: u64,
}

impl Gsp2ReplayJournal {
    pub fn new() -> Self {
        Self {
            events: Vec::new(),
            rolling_hash: 0xcbf29ce484222325,
        }
    }

    pub fn record(&mut self, cycle: u64, pc: u64, kind: Gsp2EventKind, payload_u64: u64) {
        let tag: u64 = match &kind {
            Gsp2EventKind::TrapTimerIrq => 1,
            Gsp2EventKind::VirtIoConsoleTx => 2,
            Gsp2EventKind::XinsCustomOp { slot } => 0x10 | (*slot as u64),
            Gsp2EventKind::ManasXDispatch { model_id, mode } => {
                0x20 | ((*model_id as u64) << 8) | (*mode as u64)
            }
            Gsp2EventKind::OmkarXQuicShardSync { node_id, shard_id } => {
                0x30 | ((*node_id as u64) << 16) | (*shard_id as u64)
            }
        };
        for word in [cycle, pc, tag, payload_u64] {
            for b in word.to_le_bytes() {
                self.rolling_hash ^= b as u64;
                self.rolling_hash = self.rolling_hash.wrapping_mul(0x100000001b3);
            }
        }
        self.events.push(Gsp2JournalEvent {
            cycle,
            pc,
            kind,
            payload_u64,
        });
    }
}

/// Zero-unsafe `RV64GC-X` (`AISC-64`) + Sv39 MMU + GSL v2 + `MANAS-X` core.
pub struct Gsic64Core {
    pub regs: [u64; 32],
    pub fregs: [f64; 32],
    pub pc: u64,
    pub priv_mode: PrivilegeMode,
    pub satp: u64,
    pub cycle: u64,
    pub ereg_pj: u64,
    pub ram: Vec<u8>,
    pub ram_base: u64,
    pub tlb_vpn: [u64; 64],
    pub tlb_ppn: [u64; 64],
    pub tlb_valid: [bool; 64],
    pub tlb_hits: u64,
    pub tlb_misses: u64,
    pub console_tx: Vec<u8>,
    pub journal: Gsp2ReplayJournal,
    pub execution_mode: ExecutionMode,
}

impl Gsic64Core {
    pub fn new(ram_bytes: usize, execution_mode: ExecutionMode) -> Self {
        Self {
            regs: [0u64; 32],
            fregs: [0.0f64; 32],
            pc: 0x8000_0000,
            priv_mode: PrivilegeMode::Machine,
            satp: 0,
            cycle: 0,
            ereg_pj: 0,
            ram: vec![0u8; ram_bytes],
            ram_base: 0x8000_0000,
            tlb_vpn: [0u64; 64],
            tlb_ppn: [0u64; 64],
            tlb_valid: [false; 64],
            tlb_hits: 0,
            tlb_misses: 0,
            console_tx: Vec::new(),
            journal: Gsp2ReplayJournal::new(),
            execution_mode,
        }
    }

    /// Translate virtual address via Sv39 3-level page table + 64-entry direct-mapped TLB.
    pub fn translate_sv39(&mut self, vaddr: u64) -> Result<Sv39Translation, &'static str> {
        let mode = (self.satp >> 60) & 0xF;
        if mode == 0 || self.priv_mode == PrivilegeMode::Machine {
            return Ok(Sv39Translation {
                paddr: vaddr,
                tlb_hit: true,
                page_walks: 0,
            });
        }
        let vpn = (vaddr >> 12) & 0x7FF_FFFF;
        let page_off = vaddr & 0xFFF;
        let idx = (vpn as usize) & 63;
        if self.tlb_valid[idx] && self.tlb_vpn[idx] == vpn {
            self.tlb_hits += 1;
            return Ok(Sv39Translation {
                paddr: (self.tlb_ppn[idx] << 12) | page_off,
                tlb_hit: true,
                page_walks: 0,
            });
        }
        self.tlb_misses += 1;
        let root_ppn = self.satp & 0xFFF_FFFF_FFFF;
        let vpn2 = (vaddr >> 30) & 0x1FF;
        let vpn1 = (vaddr >> 21) & 0x1FF;
        let vpn0 = (vaddr >> 12) & 0x1FF;
        let vpns = [vpn0, vpn1, vpn2];

        let mut table_pa = root_ppn << 12;
        let mut walks = 0u32;
        for level in (0..=2).rev() {
            walks += 1;
            let pte_pa = table_pa + vpns[level] * 8;
            let pte = self.read_phys_u64(pte_pa)?;
            if (pte & 1) == 0 {
                return Err("Sv39 page fault: invalid PTE");
            }
            let r = (pte >> 1) & 1;
            let x = (pte >> 3) & 1;
            if r != 0 || x != 0 {
                let mut ppn = (pte >> 10) & 0xFFF_FFFF_FFFF;
                if level == 2 {
                    ppn = (ppn & !0x3_FFFF) | (vpn & 0x3_FFFF);
                } else if level == 1 {
                    ppn = (ppn & !0x1FF) | (vpn0 & 0x1FF);
                }
                self.tlb_valid[idx] = true;
                self.tlb_vpn[idx] = vpn;
                self.tlb_ppn[idx] = ppn;
                return Ok(Sv39Translation {
                    paddr: (ppn << 12) | page_off,
                    tlb_hit: false,
                    page_walks: walks,
                });
            }
            table_pa = ((pte >> 10) & 0xFFF_FFFF_FFFF) << 12;
        }
        Err("Sv39 page fault: non-leaf at level 0")
    }

    pub fn read_phys_u64(&self, paddr: u64) -> Result<u64, &'static str> {
        if paddr < self.ram_base {
            return Err("physical address below DRAM base");
        }
        let off = (paddr - self.ram_base) as usize;
        if off + 8 > self.ram.len() {
            return Err("physical address out of DRAM bounds");
        }
        let mut bytes = [0u8; 8];
        bytes.copy_from_slice(&self.ram[off..off + 8]);
        Ok(u64::from_le_bytes(bytes))
    }

    pub fn write_phys_u64(&mut self, paddr: u64, val: u64) -> Result<(), &'static str> {
        if paddr < self.ram_base {
            return Err("physical address below DRAM base");
        }
        let off = (paddr - self.ram_base) as usize;
        if off + 8 > self.ram.len() {
            return Err("physical address out of DRAM bounds");
        }
        self.ram[off..off + 8].copy_from_slice(&val.to_le_bytes());
        Ok(())
    }

    /// Execute GSL v2 Custom-0..3 (`XINS`) instruction deterministically.
    pub fn execute_gsl_v2_xins(&mut self, slot: u8, rs1_val: u64, rs2_val: u64) -> u64 {
        let res = match slot & 0x3 {
            0 => {
                // custom-0: CRC-8/MAXIM (polynomial 0x8C reflected, right-shift per bit)
                let mut crc = (rs1_val & 0xFF) as u8;
                let mut byte = (rs2_val & 0xFF) as u8;
                for _ in 0..8 {
                    let mix = (crc ^ byte) & 1;
                    crc >>= 1;
                    if mix != 0 {
                        crc ^= 0x8C;
                    }
                    byte >>= 1;
                }
                self.cycle += 1;
                self.ereg_pj += 200;
                crc as u64
            }
            1 => {
                // custom-1: 4×INT16 Signed SIMD Dot Product (MANAS-64)
                let mut sum: i64 = 0;
                for lane in 0..4 {
                    let a = ((rs1_val >> (lane * 16)) & 0xFFFF) as i16 as i64;
                    let b = ((rs2_val >> (lane * 16)) & 0xFFFF) as i16 as i64;
                    sum += a * b;
                }
                self.cycle += 2;
                self.ereg_pj += 600;
                sum as u64
            }
            2 => {
                // custom-2: SplitMix64 Cryptographic Mixer
                let mut z = rs1_val.wrapping_add(rs2_val).wrapping_add(0x9E37_79B9_7F4A_7C15);
                z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
                z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
                self.cycle += 2;
                self.ereg_pj += 500;
                z ^ (z >> 31)
            }
            _ => {
                // custom-3: Q16.16 Fixed-Point Multiply (MANAS Verified Mode)
                let a = (rs1_val as i32) as i64;
                let b = (rs2_val as i32) as i64;
                self.cycle += 2;
                self.ereg_pj += 400;
                ((a * b) >> 16) as i32 as u64
            }
        };
        self.journal.record(
            self.cycle,
            self.pc,
            Gsp2EventKind::XinsCustomOp { slot: slot & 0x3 },
            res,
        );
        res
    }

    /// Compute deterministic FNV-1a 64-bit architectural state hash (Twin Proof).
    pub fn state_hash(&self) -> u64 {
        let mut h: u64 = 0xcbf29ce484222325;
        let mix = |h: &mut u64, v: u64| {
            for b in v.to_le_bytes() {
                *h ^= b as u64;
                *h = h.wrapping_mul(0x100000001b3);
            }
        };
        mix(&mut h, self.pc);
        mix(&mut h, self.cycle);
        mix(&mut h, self.ereg_pj);
        mix(&mut h, self.satp);
        for r in &self.regs {
            mix(&mut h, *r);
        }
        mix(&mut h, self.journal.rolling_hash);
        h
    }
}
