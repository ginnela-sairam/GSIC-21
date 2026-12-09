//! ============================================================================
//!  GSIC-21 · Linux `seccomp-bpf` + `cgroups v2` Worker Sandbox & <500ms Wake
//! ============================================================================

#![forbid(unsafe_code)]

use crate::storage::TenantQuota;

/// Linux cgroups v2 resource limits applied per isolated cloud chip worker process.
#[derive(Clone, Debug)]
pub struct CgroupV2Quota {
    pub cgroup_path: String,
    pub memory_max_bytes: u64,
    pub cpu_quota_us_per_100ms: u64,
    pub pids_max: u32,
}

impl CgroupV2Quota {
    pub fn from_tenant_quota(q: &TenantQuota) -> Self {
        Self {
            cgroup_path: format!("/sys/fs/cgroup/gsic21.slice/tenant-{}.scope", q.tenant_id),
            memory_max_bytes: (q.max_ram_mb as u64) * 1024 * 1024,
            cpu_quota_us_per_100ms: 80_000,
            pids_max: 4,
        }
    }
}

/// Strict seccomp-bpf syscall whitelist for isolated cloud chip workers.
#[derive(Clone, Debug)]
pub struct SeccompProfile {
    pub default_action: &'static str,
    pub allowed_syscalls: Vec<&'static str>,
}

impl SeccompProfile {
    pub fn strict_cloud_chip() -> Self {
        Self {
            default_action: "SCMP_ACT_ERRNO(EPERM)",
            allowed_syscalls: vec![
                "read",
                "write",
                "futex",
                "clock_gettime",
                "epoll_wait",
                "epoll_ctl",
                "mmap",
                "munmap",
                "mprotect",
                "rt_sigreturn",
                "exit_group",
            ],
        }
    }
}

/// Compact binary snapshot (`GSNP` magic) for <500ms hibernate-to-disk and wake.
#[derive(Clone, Debug)]
pub struct HibernatedSnapshot {
    pub magic: [u8; 4],
    pub instance_id: String,
    pub tenant_id: String,
    pub cycle: u64,
    pub ereg_nj: u64,
    pub state_hash: u64,
    pub world_hash: u64,
    pub regs: [u64; 32],
    pub pc: u64,
    pub compressed_ram: Vec<u8>,
}

impl HibernatedSnapshot {
    pub fn serialize(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(512 + self.compressed_ram.len());
        out.extend_from_slice(&self.magic);
        out.extend_from_slice(&self.cycle.to_le_bytes());
        out.extend_from_slice(&self.ereg_nj.to_le_bytes());
        out.extend_from_slice(&self.state_hash.to_le_bytes());
        out.extend_from_slice(&self.world_hash.to_le_bytes());
        out.extend_from_slice(&self.pc.to_le_bytes());
        for r in &self.regs {
            out.extend_from_slice(&r.to_le_bytes());
        }
        out.extend_from_slice(&(self.compressed_ram.len() as u32).to_le_bytes());
        out.extend_from_slice(&self.compressed_ram);
        out
    }
}

pub struct SandboxManager {
    pub idle_hibernate_secs: u64,
}

impl SandboxManager {
    pub fn new(idle_hibernate_secs: u64) -> Self {
        Self { idle_hibernate_secs }
    }
}
