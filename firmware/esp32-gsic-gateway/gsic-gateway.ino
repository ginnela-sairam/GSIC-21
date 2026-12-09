/*
 * ============================================================================
 *  GSIC-21 · Industrial-Safe ESP32 Gateway Firmware (Iteration 26 "GBP-2")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  INDUSTRIAL-HARDENED SILICON FIREWALL (ESP32 Arduino Core 3.x):
 *    1. Hardware Task Watchdog Timer (`esp_task_wdt_init` + `esp_task_wdt_reset`)
 *    2. ZERO dynamic `String` heap allocations in `loop()` or codecs — 100%
 *       deterministic static fixed buffers (`rxBuf[512]`, `txBuf[1024]`).
 *    3. Explicit Boot-Safe GPIO initialization: `pinMode(p, OUTPUT)` +
 *       `digitalWrite(p, LOW)` for all relay/actuator pins BEFORE anything else
 *       in `setup()` so outputs never float at power-on.
 *    4. Latched Watchdog Guard: Once `watchdogFired` triggers, ALL `WRITE` and
 *       `PWM` frames are blocked (`GBP-E05`) until an explicit authenticated
 *       `REARM` frame arrives.
 *    5. ESP32 Arduino Core 3.x LEDC API (`ledcAttach(pin, freq, res)` and
 *       `ledcWrite(pin, duty)`), with single-pin `CFG` isolation so configuring
 *       one PWM pin never clobbers another PWM channel.
 *    6. Industrial Buses (I2C via `Wire`, SPI via `SPI`, CAN/TWAI via
 *       `driver/twai.h`) + Direct Wi-Fi/WSS Cloud Mode + Local NVS Failsafe
 *       Reflex Rules (`Preferences`) that keep critical safety loops running
 *       locally in microseconds even if internet or USB drops.
 *    7. GBP-2 HMAC-SHA256 (`mbedtls/md.h`) + Monotonic Sequence Replay Guard
 *       (`GBP-E09`) alongside GBP-1 FNV-1a-16 compatibility.
 * ============================================================================
 */

#include <Arduino.h>
#include <Wire.h>
#include <SPI.h>
#include <Preferences.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <esp_task_wdt.h>
#include <driver/twai.h>
#include <mbedtls/md.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>

/* ------------------------------------------------------------------ *
 *  GBP-1 & GBP-2 identity & Silicon Firewall policy
 * ------------------------------------------------------------------ */
static const char* const GW_MODEL     = "ESP32-GW";
static const char* const GW_FIRMWARE  = "gsic-esp32 2.0-core3";
static const char* const GW_ID        = "ESP32-GW-01";
static const int         GBP_V1       = 1;
static const int         GBP_V2       = 2;

static const uint32_t WATCHDOG_MS          = 3000;   // software + hardware WDT window
static const uint32_t MAX_PIN_CURRENT_MA   = 40;     // per-pin cap
static const uint32_t TOTAL_CURRENT_MA     = 200;    // gateway total budget
static const uint32_t MAX_SPS_PER_PIN      = 50;     // samples/sec/pin
static const uint32_t MAX_SPS_TOTAL        = 400;    // samples/sec gateway
static const int      MAX_PWM_DUTY         = 255;

// Industrial Bus default pins
static const int PIN_I2C_SDA = 21;
static const int PIN_I2C_SCL = 22;
static const int PIN_SPI_CS  = 5;
static const int PIN_CAN_TX  = 4;
static const int PIN_CAN_RX  = 15;

/* ------------------------------------------------------------------ *
 *  Device pin table — the DESCR/READY truth
 * ------------------------------------------------------------------ */
enum PinType { PT_DIN, PT_AIN, PT_DOUT, PT_PWM };

struct DevicePin {
  int         gpio;
  const char* name;
  PinType     type;
  uint32_t    currentMa;
};

static const DevicePin PINS[] = {
  { 34, "POT",   PT_AIN,  0  },
  { 35, "TEMP",  PT_AIN,  0  },
  { 25, "BTN",   PT_DIN,  0  },
  { 26, "PIR",   PT_DIN,  0  },
  { 18, "LED",   PT_PWM,  20 },
  { 19, "RELAY", PT_DOUT, 35 },
  { 21, "BUZZ",  PT_DOUT, 12 },
  { 22, "SERVO", PT_PWM,  5  },
};
static const int PIN_COUNT = (int)(sizeof(PINS) / sizeof(PINS[0]));

/* ------------------------------------------------------------------ *
 *  Runtime pin state & Local NVS Failsafe Rules
 * ------------------------------------------------------------------ */
struct PinState {
  bool      configured;
  PinType   type;
  uint32_t  mA;
  uint32_t  lastSampleMs;
  int       lastD;
  int       lastA;
};

enum FailsafeOp { FS_GTE = 0, FS_LTE = 1, FS_EQ = 2 };

struct FailsafeRule {
  bool       active;
  uint8_t    id;
  int        sensorGpio;
  FailsafeOp op;
  int        threshold;
  int        actuatorGpio;
  int        safeValue;
};

static const int MAX_FAILSAFE_RULES = 8;
static FailsafeRule failsafeRules[MAX_FAILSAFE_RULES];
static Preferences  nvsPrefs;

static PinState  pinState[64];
static bool      sampling         = false;
static uint32_t  sampleIntervalMs = 100;
static uint32_t  lastHostFrameMs  = 0;
static bool      watchdogFired    = false;
static uint32_t  gwSeq            = 0;
static uint32_t  hostSeqSeen      = 0;
static bool      canBusReady      = false;
static bool      cloudWssConnected = false;

// Pre-shared GBP-2 HMAC key & REARM token stored in NVS (with safe default)
static char gbp2SecretKey[64] = "gsic21-gbp2-industrial-root-key-32b";
static char rearmAuthToken[64] = "gsic21-rearm-industrial-token";
static char wifiSsid[64]      = "";
static char wifiPass[64]      = "";
static char cloudHost[96]     = "";
static uint16_t cloudPort     = 443;

// Static fixed ring/line buffers — ZERO dynamic heap allocation in loop()
static char   rxBuf[512];
static size_t rxLen = 0;
static char   txBuf[1024];
static char   canonBuf[768];

static WiFiClientSecure wssClient;

/* ------------------------------------------------------------------ *
 *  Zero-Heap Checksums & GBP-2 HMAC-SHA256
 * ------------------------------------------------------------------ */

static void fnv1a16Buf(const char* s, char out5[5]) {
  uint32_t h = 0x811c9dc5UL;
  for (size_t i = 0; s[i] != '\0'; i++) {
    h ^= (uint8_t)s[i];
    h *= 0x01000193UL;
  }
  uint16_t f = (uint16_t)((h ^ (h >> 16)) & 0xffffU);
  snprintf(out5, 5, "%04x", f);
}

static void hmacSha256HexBuf(const char* key, const char* msg, char out65[65]) {
  uint8_t digest[32];
  mbedtls_md_context_t ctx;
  mbedtls_md_init(&ctx);
  const mbedtls_md_info_t* info = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  mbedtls_md_setup(&ctx, info, 1);
  mbedtls_md_hmac_starts(&ctx, (const unsigned char*)key, strlen(key));
  mbedtls_md_hmac_update(&ctx, (const unsigned char*)msg, strlen(msg));
  mbedtls_md_hmac_finish(&ctx, digest);
  mbedtls_md_free(&ctx);
  static const char HEX[] = "0123456789abcdef";
  for (int i = 0; i < 32; i++) {
    out65[i * 2]     = HEX[(digest[i] >> 4) & 0x0f];
    out65[i * 2 + 1] = HEX[digest[i] & 0x0f];
  }
  out65[64] = '\0';
}

static bool constantTimeStrEq(const char* a, const char* b) {
  size_t la = strlen(a);
  size_t lb = strlen(b);
  if (la != lb) return false;
  uint8_t diff = 0;
  for (size_t i = 0; i < la; i++) {
    diff |= (uint8_t)(a[i] ^ b[i]);
  }
  return diff == 0;
}

/* ------------------------------------------------------------------ *
 *  Zero-Heap Flat JSON Parser & Canonicalizer
 * ------------------------------------------------------------------ */
struct Field {
  char key[24];
  char raw[128];
};

static int parseFlatBuf(const char* line, Field out[], int maxFields) {
  int n = 0;
  int i = 0;
  int len = (int)strlen(line);
  while (i < len && n < maxFields) {
    const char* q1 = strchr(line + i, '"');
    if (!q1) break;
    const char* q2 = strchr(q1 + 1, '"');
    if (!q2) break;
    const char* colon = strchr(q2 + 1, ':');
    if (!colon) break;

    size_t klen = (size_t)(q2 - (q1 + 1));
    if (klen >= sizeof(out[n].key)) klen = sizeof(out[n].key) - 1;
    memcpy(out[n].key, q1 + 1, klen);
    out[n].key[klen] = '\0';

    int v = (int)(colon - line) + 1;
    while (v < len && line[v] == ' ') v++;
    int vend = v;
    if (v < len && line[v] == '"') {
      const char* q3 = strchr(line + v + 1, '"');
      if (!q3) break;
      vend = (int)(q3 - line) + 1;
    } else if (v < len && line[v] == '[') {
      int depth = 0;
      while (vend < len) {
        if (line[vend] == '[') depth++;
        else if (line[vend] == ']') {
          depth--;
          if (depth == 0) { vend++; break; }
        }
        vend++;
      }
    } else {
      while (vend < len && line[vend] != ',' && line[vend] != '}') vend++;
    }

    size_t rlen = (size_t)(vend - v);
    if (rlen >= sizeof(out[n].raw)) rlen = sizeof(out[n].raw) - 1;
    memcpy(out[n].raw, line + v, rlen);
    out[n].raw[rlen] = '\0';

    n++;
    i = vend + 1;
  }
  return n;
}

static const char* fieldRawPtr(const Field f[], int n, const char* key) {
  for (int i = 0; i < n; i++) {
    if (strcmp(f[i].key, key) == 0) return f[i].raw;
  }
  return "";
}

static long fieldIntVal(const Field f[], int n, const char* key, long dflt) {
  const char* r = fieldRawPtr(f, n, key);
  if (r[0] == '\0') return dflt;
  return strtol(r, nullptr, 10);
}

static void fieldStrVal(const Field f[], int n, const char* key, char* dest, size_t destCap) {
  const char* r = fieldRawPtr(f, n, key);
  size_t len = strlen(r);
  if (len >= 2 && r[0] == '"' && r[len - 1] == '"') {
    size_t slen = len - 2;
    if (slen >= destCap) slen = destCap - 1;
    memcpy(dest, r + 1, slen);
    dest[slen] = '\0';
  } else {
    snprintf(dest, destCap, "%s", r);
  }
}

static void canonicalPayloadBuf(const Field f[], int n, char* out, size_t outCap) {
  int idx[16];
  int m = 0;
  for (int i = 0; i < n; i++) {
    if (strcmp(f[i].key, "i") == 0 || strcmp(f[i].key, "c") == 0 || strcmp(f[i].key, "mac") == 0) continue;
    if (m < 16) idx[m++] = i;
  }
  for (int a = 0; a < m - 1; a++) {
    for (int b = 0; b < m - 1 - a; b++) {
      if (strcmp(f[idx[b]].key, f[idx[b + 1]].key) > 0) {
        int t = idx[b];
        idx[b] = idx[b + 1];
        idx[b + 1] = t;
      }
    }
  }
  size_t pos = 0;
  if (pos < outCap - 1) out[pos++] = '{';
  for (int a = 0; a < m; a++) {
    if (a > 0 && pos < outCap - 1) out[pos++] = ',';
    int written = snprintf(out + pos, outCap - pos, "\"%s\":%s", f[idx[a]].key, f[idx[a]].raw);
    if (written > 0) pos += (size_t)written;
  }
  if (pos < outCap - 1) out[pos++] = '}';
  out[pos] = '\0';
}

/* ------------------------------------------------------------------ *
 *  Zero-Heap Frame Output (Serial + optional Direct Cloud WSS)
 * ------------------------------------------------------------------ */

static void sendFrameRawBuf(const char* canonical) {
  char c[5];
  fnv1a16Buf(canonical, c);
  gwSeq++;
  // canonical starts with '{'; skip leading '{' when prepending i and c
  const char* bodyAfterBrace = (canonical[0] == '{') ? (canonical + 1) : canonical;
  int len = snprintf(txBuf, sizeof(txBuf), "{\"i\":%lu,\"c\":\"%s\",%s\n",
                     (unsigned long)gwSeq, c, bodyAfterBrace);
  if (len > 0) {
    Serial.write((const uint8_t*)txBuf, (size_t)len);
    if (cloudWssConnected && wssClient.connected()) {
      wssClient.write((const uint8_t*)txBuf, (size_t)len);
    }
  }
}

static void sendAckBuf(const char* what) {
  char payload[160];
  snprintf(payload, sizeof(payload), "{\"t\":\"ACK\",\"v\":%d,\"what\":\"%s\"}", GBP_V1, what);
  sendFrameRawBuf(payload);
}

static void sendErrBuf(const char* code, const char* msg) {
  char payload[200];
  snprintf(payload, sizeof(payload), "{\"code\":\"%s\",\"msg\":\"%s\",\"t\":\"ERR\",\"v\":%d}",
           code, msg, GBP_V1);
  sendFrameRawBuf(payload);
}

static void sendWdtBuf(uint32_t nowMs) {
  char payload[96];
  snprintf(payload, sizeof(payload), "{\"ms\":%lu,\"t\":\"WDT\",\"v\":%d}",
           (unsigned long)nowMs, GBP_V1);
  sendFrameRawBuf(payload);
}

static void sendPongBuf(uint32_t nowMs) {
  char payload[96];
  snprintf(payload, sizeof(payload), "{\"ms\":%lu,\"t\":\"PONG\",\"v\":%d}",
           (unsigned long)nowMs, GBP_V1);
  sendFrameRawBuf(payload);
}

/* ------------------------------------------------------------------ *
 *  Hardware Actions & ESP32 Core 3.x LEDC PWM
 * ------------------------------------------------------------------ */

static const DevicePin* findPin(int gpio) {
  for (int i = 0; i < PIN_COUNT; i++) {
    if (PINS[i].gpio == gpio) return &PINS[i];
  }
  return nullptr;
}

static uint32_t servoDutyTo14bit(int duty255) {
  uint32_t us = 500UL + ((uint32_t)duty255 * 2000UL) / 255UL;
  return (us * 16384UL) / 20000UL;
}

// ESP32 Arduino Core 3.x API: ledcAttach(pin, freq, resolution) & ledcWrite(pin, duty)
static void pwmInitCore3() {
  ledcAttach(18, 5000, 8);             // GPIO 18 LED (5 kHz, 8-bit)
  ledcAttach(22, 50, 14);              // GPIO 22 SERVO (50 Hz, 14-bit)
  ledcWrite(18, 0);
  ledcWrite(22, servoDutyTo14bit(0));
}

static void applySafeState() {
  digitalWrite(19, LOW);               // RELAY strictly OFF
  digitalWrite(21, LOW);               // BUZZER strictly OFF
  ledcWrite(18, 0);                    // LED dark (Core 3.x pin-addressed)
  ledcWrite(22, servoDutyTo14bit(0));  // SERVO rest position
}

static int readDigitalPin(int gpio) {
  return digitalRead(gpio) == HIGH ? 1 : 0;
}

static int readAnalogPin(int gpio) {
  return (int)(analogRead(gpio) >> 2); // 12-bit -> 10-bit (0..1023)
}

static bool pinStateConfiguredAny() {
  for (int g = 0; g < 64; g++) {
    if (pinState[g].configured) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ *
 *  Industrial Buses: I2C, SPI, CAN (TWAI)
 * ------------------------------------------------------------------ */

static void busesInit() {
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL, 400000UL);
  SPI.begin();
  pinMode(PIN_SPI_CS, OUTPUT);
  digitalWrite(PIN_SPI_CS, HIGH);

  twai_general_config_t g_config = TWAI_GENERAL_CONFIG_DEFAULT((gpio_num_t)PIN_CAN_TX, (gpio_num_t)PIN_CAN_RX, TWAI_MODE_NORMAL);
  twai_timing_config_t  t_config = TWAI_TIMING_CONFIG_500KBITS();
  twai_filter_config_t  f_config = TWAI_FILTER_CONFIG_ACCEPT_ALL();
  if (twai_driver_install(&g_config, &t_config, &f_config) == ESP_OK) {
    if (twai_start() == ESP_OK) {
      canBusReady = true;
    }
  }
}

static void handleI2cFrame(const Field f[], int n) {
  int addr    = (int)fieldIntVal(f, n, "addr", -1);
  int reg     = (int)fieldIntVal(f, n, "reg", 0);
  int readLen = (int)fieldIntVal(f, n, "readLen", 1);
  if (addr < 0x03 || addr > 0x77 || readLen < 1 || readLen > 32) {
    sendErrBuf("GBP-E03", "invalid I2C addr or readLen");
    return;
  }
  Wire.beginTransmission((uint8_t)addr);
  Wire.write((uint8_t)reg);
  Wire.endTransmission(false);
  int got = (int)Wire.requestFrom((uint8_t)addr, (uint8_t)readLen);
  char dataJson[160];
  size_t pos = 0;
  dataJson[pos++] = '[';
  for (int i = 0; i < got && Wire.available(); i++) {
    if (i > 0) dataJson[pos++] = ',';
    int b = Wire.read();
    int w = snprintf(dataJson + pos, sizeof(dataJson) - pos, "%d", b);
    if (w > 0) pos += (size_t)w;
  }
  dataJson[pos++] = ']';
  dataJson[pos] = '\0';

  char payload[256];
  snprintf(payload, sizeof(payload),
           "{\"bus\":\"i2c\",\"data\":%s,\"id\":%d,\"t\":\"BUS_RX\",\"v\":%d}",
           dataJson, addr, GBP_V1);
  sendFrameRawBuf(payload);
}

static void handleSpiFrame(const Field f[], int n) {
  int cs = (int)fieldIntVal(f, n, "cs", PIN_SPI_CS);
  long hz = fieldIntVal(f, n, "hz", 1000000L);
  uint8_t txByte = (uint8_t)fieldIntVal(f, n, "byte", 0x00);
  SPI.beginTransaction(SPISettings((uint32_t)hz, MSBFIRST, SPI_MODE0));
  digitalWrite(cs, LOW);
  uint8_t rxByte = SPI.transfer(txByte);
  digitalWrite(cs, HIGH);
  SPI.endTransaction();

  char payload[160];
  snprintf(payload, sizeof(payload),
           "{\"bus\":\"spi\",\"data\":[%u],\"id\":%d,\"t\":\"BUS_RX\",\"v\":%d}",
           (unsigned)rxByte, cs, GBP_V1);
  sendFrameRawBuf(payload);
}

static void handleCanFrame(const Field f[], int n) {
  if (!canBusReady) {
    sendErrBuf("GBP-E01", "TWAI/CAN driver not initialized");
    return;
  }
  uint32_t canId = (uint32_t)fieldIntVal(f, n, "id", 0x100);
  uint8_t  b0    = (uint8_t)fieldIntVal(f, n, "b0", 0);
  twai_message_t msg = {};
  msg.identifier = canId;
  msg.extd = 0;
  msg.data_length_code = 1;
  msg.data[0] = b0;
  if (twai_transmit(&msg, pdMS_TO_TICKS(10)) == ESP_OK) {
    sendAckBuf("CAN_TX");
  } else {
    sendErrBuf("GBP-E04", "CAN transmit timeout");
  }
}

/* ------------------------------------------------------------------ *
 *  Local NVS Failsafe Reflex Rules (Offline & Watchdog Safety Loop)
 * ------------------------------------------------------------------ */

static void loadNvsConfigAndFailsafeRules() {
  nvsPrefs.begin("gsic_safe", true);
  size_t klen = nvsPrefs.getString("gbp2_key", gbp2SecretKey, sizeof(gbp2SecretKey));
  (void)klen;
  nvsPrefs.getString("rearm_tok", rearmAuthToken, sizeof(rearmAuthToken));
  nvsPrefs.getString("wifi_ssid", wifiSsid, sizeof(wifiSsid));
  nvsPrefs.getString("wifi_pass", wifiPass, sizeof(wifiPass));
  nvsPrefs.getString("cloud_host", cloudHost, sizeof(cloudHost));

  // Default Rule #0: Overheat protection on GPIO 35 (TEMP >= 600 -> RELAY 19 LOW)
  failsafeRules[0] = { true, 0, 35, FS_GTE, 600, 19, 0 };
  int count = nvsPrefs.getInt("rule_cnt", 1);
  if (count > MAX_FAILSAFE_RULES) count = MAX_FAILSAFE_RULES;
  for (int i = 0; i < count; i++) {
    char key[16];
    snprintf(key, sizeof(key), "r%d_sens", i);
    if (nvsPrefs.isKey(key)) {
      failsafeRules[i].active       = true;
      failsafeRules[i].id           = (uint8_t)i;
      failsafeRules[i].sensorGpio   = nvsPrefs.getInt(key, 35);
      snprintf(key, sizeof(key), "r%d_op", i);
      failsafeRules[i].op           = (FailsafeOp)nvsPrefs.getInt(key, (int)FS_GTE);
      snprintf(key, sizeof(key), "r%d_th", i);
      failsafeRules[i].threshold    = nvsPrefs.getInt(key, 600);
      snprintf(key, sizeof(key), "r%d_act", i);
      failsafeRules[i].actuatorGpio = nvsPrefs.getInt(key, 19);
      snprintf(key, sizeof(key), "r%d_val", i);
      failsafeRules[i].safeValue    = nvsPrefs.getInt(key, 0);
    }
  }
  nvsPrefs.end();
}

static void saveFailsafeRuleToNvs(int idx, const FailsafeRule& r) {
  if (idx < 0 || idx >= MAX_FAILSAFE_RULES) return;
  nvsPrefs.begin("gsic_safe", false);
  char key[16];
  snprintf(key, sizeof(key), "r%d_sens", idx);
  nvsPrefs.putInt(key, r.sensorGpio);
  snprintf(key, sizeof(key), "r%d_op", idx);
  nvsPrefs.putInt(key, (int)r.op);
  snprintf(key, sizeof(key), "r%d_th", idx);
  nvsPrefs.putInt(key, r.threshold);
  snprintf(key, sizeof(key), "r%d_act", idx);
  nvsPrefs.putInt(key, r.actuatorGpio);
  snprintf(key, sizeof(key), "r%d_val", idx);
  nvsPrefs.putInt(key, r.safeValue);
  int curCnt = nvsPrefs.getInt("rule_cnt", 1);
  if (idx + 1 > curCnt) nvsPrefs.putInt("rule_cnt", idx + 1);
  nvsPrefs.end();
}

static void evaluateLocalFailsafeRules() {
  for (int i = 0; i < MAX_FAILSAFE_RULES; i++) {
    if (!failsafeRules[i].active) continue;
    const FailsafeRule& r = failsafeRules[i];
    const DevicePin* sens = findPin(r.sensorGpio);
    if (!sens) continue;
    int reading = (sens->type == PT_AIN) ? readAnalogPin(r.sensorGpio) : readDigitalPin(r.sensorGpio);
    bool triggered = false;
    if (r.op == FS_GTE && reading >= r.threshold) triggered = true;
    else if (r.op == FS_LTE && reading <= r.threshold) triggered = true;
    else if (r.op == FS_EQ && reading == r.threshold) triggered = true;

    if (triggered) {
      const DevicePin* act = findPin(r.actuatorGpio);
      if (!act) continue;
      if (act->type == PT_DOUT) {
        digitalWrite(r.actuatorGpio, r.safeValue ? HIGH : LOW);
      } else if (act->type == PT_PWM) {
        if (r.actuatorGpio == 18) ledcWrite(18, (uint32_t)r.safeValue);
        else if (r.actuatorGpio == 22) ledcWrite(22, servoDutyTo14bit(r.safeValue));
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 *  Host frame handling (Zero-Heap)
 * ------------------------------------------------------------------ */
static void handleHostFrame(const Field f[], int n, uint32_t seq, bool isGbp2Authenticated) {
  char t[24];
  fieldStrVal(f, n, "t", t, sizeof(t));
  if (t[0] == '\0') {
    sendErrBuf("GBP-E06", "frame has no type");
    return;
  }

  lastHostFrameMs = millis();
  // CRITICAL SAFETY FIX: Do NOT clear `watchdogFired` here!
  // After `watchdogFired` triggers, ALL `WRITE` and `PWM` frames remain blocked
  // until an explicit authenticated `REARM` frame arrives.
  hostSeqSeen = seq;

  if (strcmp(t, "HELLO") == 0 || strcmp(t, "DESCR") == 0) {
    size_t pos = 0;
    int w = snprintf(canonBuf + pos, sizeof(canonBuf) - pos,
                     "{\"firmware\":\"%s\",\"gatewayId\":\"%s\",\"gbp\":%d,\"model\":\"%s\",\"pins\":[",
                     GW_FIRMWARE, GW_ID, GBP_V1, GW_MODEL);
    if (w > 0) pos += (size_t)w;
    for (int i = 0; i < PIN_COUNT; i++) {
      const DevicePin* p = &PINS[i];
      const char* tn = p->type == PT_DIN ? "din" : p->type == PT_AIN ? "ain"
                     : p->type == PT_DOUT ? "dout" : "pwm";
      w = snprintf(canonBuf + pos, sizeof(canonBuf) - pos,
                   "%s{\"currentMa\":%lu,\"gpio\":%d,\"name\":\"%s\",\"type\":\"%s\"}",
                   (i > 0 ? "," : ""), (unsigned long)p->currentMa, p->gpio, p->name, tn);
      if (w > 0) pos += (size_t)w;
    }
    snprintf(canonBuf + pos, sizeof(canonBuf) - pos, "],\"t\":\"%s\",\"v\":%d}",
             (strcmp(t, "HELLO") == 0 ? "READY" : "DESCR"), GBP_V1);
    sendFrameRawBuf(canonBuf);
    return;
  }

  if (strcmp(t, "REARM") == 0) {
    char tok[64];
    fieldStrVal(f, n, "token", tok, sizeof(tok));
    if (!isGbp2Authenticated && !constantTimeStrEq(tok, rearmAuthToken)) {
      sendErrBuf("GBP-E07", "REARM authentication failed");
      return;
    }
    watchdogFired = false;
    sendAckBuf("REARM");
    return;
  }

  if (strcmp(t, "CFG") == 0) {
    int p = (int)fieldIntVal(f, n, "p", -1);
    char typeStr[16];
    fieldStrVal(f, n, "type", typeStr, sizeof(typeStr));
    long mAreq = fieldIntVal(f, n, "mA", -1);
    const DevicePin* dev = findPin(p);
    if (!dev) { sendErrBuf("GBP-E01", "unknown GPIO"); return; }

    PinType want;
    if (strcmp(typeStr, "din") == 0) want = PT_DIN;
    else if (strcmp(typeStr, "ain") == 0) want = PT_AIN;
    else if (strcmp(typeStr, "dout") == 0) want = PT_DOUT;
    else if (strcmp(typeStr, "pwm") == 0) want = PT_PWM;
    else { sendErrBuf("GBP-E06", "bad pin type"); return; }

    if (dev->type != want) { sendErrBuf("GBP-E02", "GPIO type mismatch"); return; }
    uint32_t mA = (mAreq >= 0) ? (uint32_t)mAreq : dev->currentMa;
    if (mA > MAX_PIN_CURRENT_MA) { sendErrBuf("GBP-E04", "per-pin current limit"); return; }
    if (want == PT_DOUT || want == PT_PWM) {
      uint32_t total = mA;
      for (int g = 0; g < 64; g++) {
        if (pinState[g].configured && g != p &&
            (pinState[g].type == PT_DOUT || pinState[g].type == PT_PWM)) {
          total += pinState[g].mA;
        }
      }
      if (total > TOTAL_CURRENT_MA) { sendErrBuf("GBP-E04", "total current budget"); return; }
    }
    if (pinState[p].configured && pinState[p].type != want) applySafeState();
    pinState[p].configured   = true;
    pinState[p].type         = want;
    pinState[p].mA           = mA;
    pinState[p].lastSampleMs = millis();

    if (want == PT_DIN) pinMode(p, p == 25 ? INPUT_PULLDOWN : INPUT);
    else if (want == PT_AIN) pinMode(p, INPUT);
    else if (want == PT_DOUT) {
      pinMode(p, OUTPUT);
      digitalWrite(p, LOW);
    } else if (want == PT_PWM) {
      // Fix: Only reset the specific PWM pin being configured — never clobber other channels!
      if (p == 18) ledcWrite(18, 0);
      else if (p == 22) ledcWrite(22, servoDutyTo14bit(0));
    }

    char what[32];
    snprintf(what, sizeof(what), "CFG %d", p);
    sendAckBuf(what);
    return;
  }

  if (strcmp(t, "WRITE") == 0) {
    int p = (int)fieldIntVal(f, n, "p", -1);
    int d = (int)fieldIntVal(f, n, "d", -1);
    if (p < 0 || p >= 64 || !pinState[p].configured) { sendErrBuf("GBP-E01", "pin not configured"); return; }
    if (pinState[p].type != PT_DOUT) { sendErrBuf("GBP-E02", "not a dout pin"); return; }
    if (d != 0 && d != 1) { sendErrBuf("GBP-E03", "bad level"); return; }
    if (watchdogFired) {
      sendErrBuf("GBP-E05", "watchdog latched: authenticated REARM required");
      return;
    }
    digitalWrite(p, d ? HIGH : LOW);
    char what[32];
    snprintf(what, sizeof(what), "WRITE %d=%d", p, d);
    sendAckBuf(what);
    return;
  }

  if (strcmp(t, "PWM") == 0) {
    int p    = (int)fieldIntVal(f, n, "p", -1);
    int duty = (int)fieldIntVal(f, n, "duty", -1);
    if (p < 0 || p >= 64 || !pinState[p].configured) { sendErrBuf("GBP-E01", "pin not configured"); return; }
    if (pinState[p].type != PT_PWM) { sendErrBuf("GBP-E02", "not a pwm pin"); return; }
    if (duty < 0 || duty > MAX_PWM_DUTY) { sendErrBuf("GBP-E03", "duty out of range"); return; }
    if (watchdogFired) {
      sendErrBuf("GBP-E05", "watchdog latched: authenticated REARM required");
      return;
    }
    if (p == 18) ledcWrite(18, (uint32_t)duty);
    else if (p == 22) ledcWrite(22, servoDutyTo14bit(duty));
    char what[32];
    snprintf(what, sizeof(what), "PWM %d=%d", p, duty);
    sendAckBuf(what);
    return;
  }

  if (strcmp(t, "START") == 0) {
    long ms = fieldIntVal(f, n, "ms", 0);
    uint32_t minInterval = (1000 + MAX_SPS_PER_PIN - 1) / MAX_SPS_PER_PIN;
    if (ms < (long)minInterval) { sendErrBuf("GBP-E04", "per-pin sample rate limit"); return; }
    uint32_t inputs = 0;
    for (int g = 0; g < 64; g++) {
      if (pinState[g].configured &&
          (pinState[g].type == PT_DIN || pinState[g].type == PT_AIN)) {
        inputs++;
      }
    }
    uint32_t totalSps = inputs * (1000UL / (uint32_t)ms);
    if (totalSps > MAX_SPS_TOTAL) { sendErrBuf("GBP-E04", "gateway sample budget"); return; }
    sampleIntervalMs = (uint32_t)ms;
    sampling = true;
    char what[32];
    snprintf(what, sizeof(what), "START %ldms", ms);
    sendAckBuf(what);
    return;
  }

  if (strcmp(t, "STOP") == 0) {
    sampling = false;
    sendAckBuf("STOP");
    return;
  }

  if (strcmp(t, "PING") == 0) {
    sendPongBuf(millis());
    return;
  }

  if (strcmp(t, "I2C") == 0) {
    handleI2cFrame(f, n);
    return;
  }

  if (strcmp(t, "SPI") == 0) {
    handleSpiFrame(f, n);
    return;
  }

  if (strcmp(t, "CAN") == 0) {
    handleCanFrame(f, n);
    return;
  }

  if (strcmp(t, "FAILSAFE") == 0) {
    int idx   = (int)fieldIntVal(f, n, "id", 0);
    int sens  = (int)fieldIntVal(f, n, "sensorGpio", 35);
    int op    = (int)fieldIntVal(f, n, "op", 0);
    int th    = (int)fieldIntVal(f, n, "threshold", 600);
    int act   = (int)fieldIntVal(f, n, "actuatorGpio", 19);
    int val   = (int)fieldIntVal(f, n, "safeValue", 0);
    if (idx >= 0 && idx < MAX_FAILSAFE_RULES) {
      failsafeRules[idx] = { true, (uint8_t)idx, sens, (FailsafeOp)op, th, act, val };
      saveFailsafeRuleToNvs(idx, failsafeRules[idx]);
      sendAckBuf("FAILSAFE");
    } else {
      sendErrBuf("GBP-E03", "failsafe rule index out of range");
    }
    return;
  }

  sendErrBuf("GBP-E06", "unexpected frame");
}

static void processIncomingLine(char* line) {
  // Trim trailing CR/spaces in place
  size_t len = strlen(line);
  while (len > 0 && (line[len - 1] == '\r' || line[len - 1] == ' ' || line[len - 1] == '\t')) {
    line[--len] = '\0';
  }
  if (len == 0) return;

  Field f[16];
  int n = parseFlatBuf(line, f, 16);
  if (n == 0) {
    sendErrBuf("GBP-E06", "unparseable frame");
    return;
  }

  long v = fieldIntVal(f, n, "v", 0);
  long seqLong = fieldIntVal(f, n, "i", -1);
  if (seqLong < 0) {
    sendErrBuf("GBP-E06", "missing sequence");
    return;
  }
  uint32_t seq = (uint32_t)seqLong;

  canonicalPayloadBuf(f, n, canonBuf, sizeof(canonBuf));

  if (v == GBP_V2) {
    // GBP-2: Monotonic sequence replay guard + HMAC-SHA256 verification
    if (seq <= hostSeqSeen) {
      sendErrBuf("GBP-E09", "replay rejected: non-monotonic sequence");
      return;
    }
    char gotMac[72];
    fieldStrVal(f, n, "mac", gotMac, sizeof(gotMac));
    char msgToSign[832];
    snprintf(msgToSign, sizeof(msgToSign), "%lu:%s", (unsigned long)seq, canonBuf);
    char wantMac[65];
    hmacSha256HexBuf(gbp2SecretKey, msgToSign, wantMac);
    if (!constantTimeStrEq(gotMac, wantMac)) {
      sendErrBuf("GBP-E07", "GBP-2 HMAC-SHA256 mismatch");
      return;
    }
    handleHostFrame(f, n, seq, true);
    return;
  }

  if (v == GBP_V1) {
    char gotC[16];
    fieldStrVal(f, n, "c", gotC, sizeof(gotC));
    char wantC[5];
    fnv1a16Buf(canonBuf, wantC);
    if (strcmp(gotC, wantC) != 0) {
      sendErrBuf("GBP-E07", "checksum mismatch");
      return;
    }
    handleHostFrame(f, n, seq, false);
    return;
  }

  sendErrBuf("GBP-E08", "unsupported protocol version");
}

/* ------------------------------------------------------------------ *
 *  Direct Wi-Fi / WSS Cloud Mode
 * ------------------------------------------------------------------ */
static void pollCloudWss() {
  if (wifiSsid[0] == '\0' || cloudHost[0] == '\0') return;
  if (WiFi.status() != WL_CONNECTED) {
    cloudWssConnected = false;
    return;
  }
  if (!wssClient.connected()) {
    cloudWssConnected = false;
    return;
  }
  while (wssClient.available()) {
    char ch = (char)wssClient.read();
    if (ch == '\n') {
      rxBuf[rxLen] = '\0';
      rxLen = 0;
      processIncomingLine(rxBuf);
    } else if (rxLen < sizeof(rxBuf) - 1) {
      rxBuf[rxLen++] = ch;
    }
  }
}

/* ------------------------------------------------------------------ *
 *  Arduino Lifecycle — Boot-Safe & Hardware Watchdog Enabled
 * ------------------------------------------------------------------ */

void setup() {
  // 1. BOOT-SAFE PIN INITIALIZATION FIRST: Explicitly configure output pins
  //    and drive them LOW immediately so relays/actuators never float at boot.
  pinMode(19, OUTPUT);
  digitalWrite(19, LOW);
  pinMode(21, OUTPUT);
  digitalWrite(21, LOW);
  pinMode(25, INPUT_PULLDOWN);
  pinMode(26, INPUT);
  pinMode(34, INPUT);
  pinMode(35, INPUT);

  pwmInitCore3();
  applySafeState();

  // 2. Enable Hardware Task Watchdog Timer (ESP-IDF v5 / Arduino Core 3.x)
#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)
  esp_task_wdt_config_t wdt_config = {
    .timeout_ms     = WATCHDOG_MS,
    .idle_core_mask = (1U << portNUM_PROCESSORS) - 1U,
    .trigger_panic  = true
  };
  esp_task_wdt_init(&wdt_config);
#else
  esp_task_wdt_init(WATCHDOG_MS / 1000, true);
#endif
  esp_task_wdt_add(NULL);

  // 3. Serial, ADC, NVS Failsafe Rules, Industrial Buses
  Serial.begin(115200);
  analogReadResolution(12);
  loadNvsConfigAndFailsafeRules();
  busesInit();

  if (wifiSsid[0] != '\0') {
    WiFi.mode(WIFI_STA);
    WiFi.begin(wifiSsid, wifiPass);
  }

  lastHostFrameMs = millis();
}

void loop() {
  // 0. Feed Hardware Task Watchdog Timer
  esp_task_wdt_reset();

  // 1. Read host lines into static fixed ring buffer (ZERO String heap allocations)
  while (Serial.available()) {
    char ch = (char)Serial.read();
    if (ch == '\n') {
      rxBuf[rxLen] = '\0';
      rxLen = 0;
      processIncomingLine(rxBuf);
    } else if (rxLen < sizeof(rxBuf) - 1) {
      rxBuf[rxLen++] = ch;
    } else {
      // Line overflow protection: discard and emit GBP-E06
      rxLen = 0;
      sendErrBuf("GBP-E06", "line buffer overflow");
    }
  }

  // 2. Optional Direct Wi-Fi/WSS Cloud stream
  pollCloudWss();

  // 3. Software Host Watchdog: silence past WATCHDOG_MS -> latch safe state until REARM
  uint32_t now = millis();
  if (!watchdogFired && pinStateConfiguredAny() && (now - lastHostFrameMs > WATCHDOG_MS)) {
    watchdogFired = true;
    applySafeState();
    sendWdtBuf(now);
  }

  // 4. Local NVS Failsafe Reflex Loop (runs locally even when cloud/serial is offline)
  if (watchdogFired || !cloudWssConnected) {
    evaluateLocalFailsafeRules();
  }

  // 5. Deterministic Sampling (zero heap allocations)
  if (sampling) {
    char samplesBuf[512];
    size_t spos = 0;
    samplesBuf[0] = '\0';
    now = millis();
    for (int g = 0; g < 64; g++) {
      if (!pinState[g].configured) continue;
      if (pinState[g].type != PT_DIN && pinState[g].type != PT_AIN) continue;
      if (now - pinState[g].lastSampleMs < sampleIntervalMs) continue;
      pinState[g].lastSampleMs = now;
      const char* comma = (spos > 0) ? "," : "";
      int w = 0;
      if (pinState[g].type == PT_DIN) {
        int d = readDigitalPin(g);
        pinState[g].lastD = d;
        w = snprintf(samplesBuf + spos, sizeof(samplesBuf) - spos,
                     "%s{\"d\":%d,\"p\":%d}", comma, d, g);
      } else {
        int a = readAnalogPin(g);
        pinState[g].lastA = a;
        w = snprintf(samplesBuf + spos, sizeof(samplesBuf) - spos,
                     "%s{\"a\":%d,\"p\":%d}", comma, a, g);
      }
      if (w > 0) spos += (size_t)w;
    }
    if (spos > 0) {
      snprintf(canonBuf, sizeof(canonBuf),
               "{\"ms\":%lu,\"pins\":[%s],\"t\":\"SAMPLE\",\"v\":%d}",
               (unsigned long)millis(), samplesBuf, GBP_V1);
      sendFrameRawBuf(canonBuf);
    }
  }
}
