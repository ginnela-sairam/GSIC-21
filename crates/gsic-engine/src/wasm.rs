//! ============================================================================
//!  TIER 1 — WEBASSEMBLY (`wasm32-unknown-unknown`) WEB WORKER ABI
//! ============================================================================
//!  Provides a deterministic handle table so the exact same Rust crate compiles
//!  to `wasm32-unknown-unknown` and executes inside a browser Web Worker
//!  bit-identically to the cloud server.
//! ============================================================================

use crate::jit::{execute_cranelift_jit_batch, lower_rv64_block_to_cranelift_ir, JitTier};
use crate::{ExecutionMode, Gsic64Core};

pub struct WasmWorkerSession {
    pub core: Gsic64Core,
}

impl WasmWorkerSession {
    pub fn new_verified(ram_bytes: usize) -> Self {
        Self {
            core: Gsic64Core::new(ram_bytes, ExecutionMode::DeterministicVerified),
        }
    }

    pub fn run_rv64_block_in_worker(&mut self, entry_pc: u64, words: &[u32], iterations: u32) -> u64 {
        let ir = lower_rv64_block_to_cranelift_ir(entry_pc, words);
        let rep = execute_cranelift_jit_batch(
            &mut self.core,
            &ir,
            iterations,
            JitTier::WasmWorkerBasicBlockJit,
        );
        rep.state_hash
    }
}
