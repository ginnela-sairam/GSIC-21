//! ============================================================================
//!  GSIC-21 · PostgreSQL / SQLite-WAL + S3 / Cloudflare R2 Storage & GSP-2 Wire
//! ============================================================================

#![forbid(unsafe_code)]

#[derive(Clone, Debug)]
pub struct CloudStorageConfig {
    pub database_url: String,
    pub s3_endpoint: String,
    pub s3_bucket: String,
}

#[derive(Clone, Debug)]
pub struct TenantQuota {
    pub tenant_id: String,
    pub max_chips: u32,
    pub max_cpu_mips: u32,
    pub max_gpu_tflops: f32,
    pub max_ram_mb: u32,
    pub max_storage_mb: u32,
    pub rate_limit_rps: u32,
}

/// Canonical PostgreSQL / SQLite-WAL schema for users, tenants, chip instances,
/// snapshots, and replay journals.
pub const CLOUD_OS_SQL_SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  oauth_provider TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id),
  plan TEXT NOT NULL DEFAULT 'pro',
  max_chips INTEGER NOT NULL DEFAULT 128,
  max_cpu_mips INTEGER NOT NULL DEFAULT 2000,
  max_gpu_tflops REAL NOT NULL DEFAULT 24.0,
  max_ram_mb INTEGER NOT NULL DEFAULT 4096,
  max_storage_mb INTEGER NOT NULL DEFAULT 16384,
  rate_limit_rps INTEGER NOT NULL DEFAULT 500
);

CREATE TABLE IF NOT EXISTS api_keys (
  key_hash TEXT PRIMARY KEY,
  key_prefix TEXT NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  scopes TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  revoked_at BIGINT
);

CREATE TABLE IF NOT EXISTS chip_instances (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  owner_username TEXT NOT NULL,
  chip_slug TEXT NOT NULL,
  chip_name TEXT NOT NULL,
  arch TEXT NOT NULL,
  status TEXT NOT NULL,
  origin_json TEXT NOT NULL,
  world_hash TEXT NOT NULL,
  state_hash TEXT NOT NULL,
  cycle BIGINT NOT NULL,
  ereg BIGINT NOT NULL,
  s3_artifact_key TEXT,
  s3_rootfs_key TEXT,
  s3_model_key TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chip_instances_tenant ON chip_instances(tenant_id);
CREATE INDEX IF NOT EXISTS idx_chip_instances_public ON chip_instances(owner_username, chip_slug);

CREATE TABLE IF NOT EXISTS chip_snapshots (
  instance_id TEXT PRIMARY KEY REFERENCES chip_instances(id) ON DELETE CASCADE,
  snapshot_seq INTEGER NOT NULL,
  compressed_bytes BLOB NOT NULL,
  byte_size INTEGER NOT NULL,
  wake_latency_ms REAL NOT NULL,
  state_hash TEXT NOT NULL,
  world_hash TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS replay_journals (
  instance_id TEXT NOT NULL REFERENCES chip_instances(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  op TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  world_hash TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (instance_id, seq)
);
"#;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Gsp2Channel {
    IoPinsRxTx = 0x01,
    Display60Fps = 0x02,
    AudioDma = 0x03,
    ControlAttest = 0x04,
}

#[derive(Clone, Debug)]
pub struct Gsp2BinaryFrame {
    pub magic: [u8; 4],
    pub channel: Gsp2Channel,
    pub seq: u32,
    pub instance_uuid_prefix: u64,
    pub cycle: u64,
    pub ereg_nj: u64,
    pub payload: Vec<u8>,
}

impl Gsp2BinaryFrame {
    pub fn encode(&self) -> Vec<u8> {
        let mut buf = Vec::with_capacity(37 + self.payload.len());
        buf.extend_from_slice(&self.magic);
        buf.push(self.channel as u8);
        buf.extend_from_slice(&self.seq.to_le_bytes());
        buf.extend_from_slice(&self.instance_uuid_prefix.to_le_bytes());
        buf.extend_from_slice(&self.cycle.to_le_bytes());
        buf.extend_from_slice(&self.ereg_nj.to_le_bytes());
        buf.extend_from_slice(&(self.payload.len() as u32).to_le_bytes());
        buf.extend_from_slice(&self.payload);
        buf
    }
}
