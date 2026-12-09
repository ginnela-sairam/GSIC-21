/**
 * ============================================================================
 *  GSIC-21 · On-chip TENSOR programs (Iteration 15 "TENSOR")
 * ============================================================================
 *  GASM generators that bake the frozen MANAS-MLP-1 model, its dataset and
 *  the canonical training loop into real chip programs:
 *
 *    manasInferenceAsm()  — neural inference ON the MANAS-T1 chip
 *                           (QMUL/QMAC/TACT — bit-exact twin of the TS
 *                           golden model: the TENSOR TWIN PROOF)
 *    scalarInferenceAsm() — the SAME network, base ISA ONLY (a real 3-cycle
 *                           MUL load/store machine: the honest CPU side of
 *                           the end-card benchmark)
 *    manasTrainAsm()      — THE LEARNING CHIP: canonical per-sample SGD from
 *                           QRAND-initialised weights. Retraining on-chip
 *                           reproduces the shipped frozen weights bit-exactly.
 *
 *  Register contracts (all subroutines):
 *    layer    in: R0=W R1=B R2=SRC R3=DST R4=n R5=m R6=act(255=none)
 *             out: clobbers R7..R13 (R0..R6 preserved)
 *    qmul_sub in: R1=a R2=b → R3 = qmul(a,b); preserves R9, R11, R12, R14;
 *             clobbers R1..R8, R10, R13 and scratch memory
 *    stanh    in: R1=x → R3 = manasTanh(x); same contract as qmul_sub
 *    smac     in: R1=a R2=b R9=acc → R3 = qsat(acc + qmul(a,b))
 *    print_signed : R1 signed decimal on UART; clobbers R1..R5
 * ============================================================================
 */

import type { Dataset } from "./tensor";
import { assemble } from "./assembler";
import { Machine } from "./simulator";

/* ------------------------- shared memory map ------------------------- */

export const MANAS_MEM = {
  X: 512, // inference input (16)
  W1: 576, // 24×16
  B1: 1024, // 24
  W2: 1088, // 3×24
  B2: 1216, // 3
  H: 1280, // 24 hidden activations
  Y: 1408, // 3 outputs
} as const;

/** Scalar-path scratch (base-ISA subroutines). */
const SCALAR_SCRATCH = 2400;

function words(addr: number, name: string, vals: number[] | Int32Array, perLine = 8): string {
  const lines: string[] = [`${name}:  .org ${addr}`];
  const arr = Array.from(vals);
  for (let i = 0; i < arr.length; i += perLine) {
    lines.push("  .word " + arr.slice(i, i + perLine).join(", "));
  }
  return lines.join("\n");
}

/** Load a full int32 constant (LDI sign-extends at 16 bits, so anything
 *  outside [-32768, 32767] needs the LDI + LDIH pair). */
function ldi32(reg: number, v: number): string {
  const low = v & 0xffff;
  const simmLow = low >= 0x8000 ? low - 0x10000 : low;
  const high = (v >>> 16) & 0xffff;
  if (v >= -32768 && v <= 32767) return `LDI  R${reg}, ${v}`;
  return `LDI  R${reg}, ${simmLow}\n  LDIH R${reg}, ${high}`;
}

/* ------------------------- the dense-layer subroutine ------------------------- */

/** Absolute scratch slot where `layer` parks its return address
 *  (the scalar variant CALLs smac/stanh, which would clobber R14). */
const LAYER_R14_SLOT = 2460;

function layerSub(mac: string, act: string): string {
  return `; ---- layer subroutine : R0=W R1=B R2=SRC R3=DST R4=n R5=m R6=act(255=none)
; DST[j] = act( sum_k W[j*n+k]*SRC[k] + B[j] )   — clobbers R7..R13
layer:
  LDI  R13, ${LAYER_R14_SLOT}
  ST   R13, 0, R14           ; save return address (scalar path nests calls)
  LDI  R7, 0                ; j = 0
layer_j:
  LDI  R9, 0                ; acc = 0
  LDI  R8, 0                ; k = 0
layer_k:
  MUL  R10, R7, R4          ; j*n
  ADD  R10, R10, R8         ; + k
  ADD  R10, R10, R0         ; + Wbase
  LD   R11, R10, 0          ; w
  ADD  R10, R8, R2          ; SRC + k
  LD   R12, R10, 0          ; x[k]
${mac}
  INC  R8
  CMP  R8, R4
  JLT  layer_k
  ADD  R10, R7, R1          ; B + j
  LD   R11, R10, 0          ; b[j]
  ADD  R9, R9, R11          ; z = acc + b
${act}
  ADD  R10, R7, R3          ; DST + j
  ST   R10, 0, R9           ; DST[j] = z
  INC  R7
  CMP  R7, R5
  JLT  layer_j
  LDI  R13, ${LAYER_R14_SLOT}
  LD   R14, R13, 0           ; restore return address
  RET`;
}

const MAC_MANAS = `  XINS QMAC, R9, R11, R12   ; acc = sat(acc + w·x)  — the MAC unit`;
const ACT_MANAS = `  CMPI R6, 255
  JZ   layer_noact
  XINS TACT, R9, R9, R6     ; z = act[R6](z)
layer_noact:`;

const SCALAR_SAVE = `  LDI  R13, ${SCALAR_SCRATCH + 50}
  ST   R13, 0, R0            ; save the whole layer ABI (R0..R8): the base-ISA
  ST   R13, 1, R1            ; subroutines clobber freely — the scalar cost
  ST   R13, 2, R2            ; of NOT having extensions, paid honestly
  ST   R13, 3, R3
  ST   R13, 4, R4
  ST   R13, 5, R5
  ST   R13, 6, R6
  ST   R13, 7, R7
  ST   R13, 8, R8`;
const SCALAR_RESTORE = `  LDI  R13, ${SCALAR_SCRATCH + 50}
  LD   R0, R13, 0
  LD   R1, R13, 1
  LD   R2, R13, 2
  LD   R3, R13, 3
  LD   R4, R13, 4
  LD   R5, R13, 5
  LD   R6, R13, 6
  LD   R7, R13, 7
  LD   R8, R13, 8`;
const MAC_SCALAR = `${SCALAR_SAVE}
  MOV  R1, R11               ; a = w
  MOV  R2, R12               ; b = x
  CALL smac                  ; R3 = sat(acc + w·x)
  MOV  R9, R3                ; acc = result (before R3 is restored)
${SCALAR_RESTORE}`;
const ACT_SCALAR = `  CMPI R6, 255
  JZ   layer_noact
${SCALAR_SAVE}
  MOV  R1, R9                ; z
  CALL stanh                 ; R3 = tanh(z)
  MOV  R9, R3                ; z = result (before R3 is restored)
${SCALAR_RESTORE}
layer_noact:`;

/* ------------------------- UART helper ------------------------- */

const PRINT_SIGNED = `; ---- print_signed : R1 as signed decimal on UART (clobbers R1..R5) ----
print_signed:
  CMPI R1, 0
  JGE  ps_pos
  LDI  R2, 45               ; '-'
  TXP  R2
  NEG  R1, R1
ps_pos:
  LDI  R5, 10
  LDI  R2, 0
ps_loop:
  MOD  R3, R1, R5
  PSH  R3
  ADDI R2, R2, 1
  DIV  R1, R1, R5
  JNZ  ps_loop
ps_out:
  CMPI R2, 0
  JZ   ps_done
  POP  R3
  ADDI R3, R3, 48
  TXP  R3
  DEC  R2
  JMP  ps_out
ps_done:
  RET`;

/* ------------------------- argmax + answer block ------------------------- */

function argmaxAndAnswer(withUart: boolean): string {
  return `  ; ---- argmax over Y[0..2] ----
  LDI  R10, ${MANAS_MEM.Y}
  LD   R9, R10, 0            ; bestv = Y[0]
  LDI  R7, 0                 ; best = 0
  LDI  R8, 1                 ; i = 1
am_loop:
  CMPI R8, 3
  JGE  am_done
  LDI  R10, ${MANAS_MEM.Y}
  ADD  R10, R10, R8
  LD   R11, R10, 0           ; Y[i]
  SUB  R12, R11, R9
  JLE  am_next
  MOV  R7, R8                ; best = i
  MOV  R9, R11               ; bestv = Y[i]
am_next:
  INC  R8
  JMP  am_loop
am_done:
  ; ---- OUT0..OUT2 one-hot answer ----
  LDI  R11, 1
  CMPI R7, 0
  JZ   pin0
  LDI  R11, 0
pin0:
  PINW R11, 0
  LDI  R11, 1
  CMPI R7, 1
  JZ   pin1
  LDI  R11, 0
pin1:
  PINW R11, 1
  LDI  R11, 1
  CMPI R7, 2
  JZ   pin2
  LDI  R11, 0
pin2:
  PINW R11, 2${withUart ? `
  ; ---- UART : "CLASS:" d " Y:" y0 "," y1 "," y2 "\\n" ----
  LDI  R1, 67                ; 'C'
  TXP  R1
  LDI  R1, 76                ; 'L'
  TXP  R1
  LDI  R1, 65                ; 'A'
  TXP  R1
  LDI  R1, 83                ; 'S'
  TXP  R1
  LDI  R1, 83
  TXP  R1
  LDI  R1, 58                ; ':'
  TXP  R1
  ADDI R1, R7, 48            ; '0' + class
  TXP  R1
  LDI  R1, 32                ; ' '
  TXP  R1
  LDI  R1, 89                ; 'Y'
  TXP  R1
  LDI  R1, 58
  TXP  R1
  LDI  R10, ${MANAS_MEM.Y}
  LD   R1, R10, 0
  CALL print_signed
  LDI  R1, 44                ; ','
  TXP  R1
  LDI  R10, ${MANAS_MEM.Y}
  ADDI R10, R10, 1
  LD   R1, R10, 0
  CALL print_signed
  LDI  R1, 44
  TXP  R1
  LDI  R10, ${MANAS_MEM.Y}
  ADDI R10, R10, 2
  LD   R1, R10, 0
  CALL print_signed
  LDI  R1, 10                ; '\\n'
  TXP  R1` : ""}`;
}

/* ========================================================================== *
 *  1 · NEURAL INFERENCE on MANAS-T1 (the TENSOR TWIN PROOF program)
 * ========================================================================== */

export function manasInferenceAsm(input: number[], weights: number[] | Int32Array): string {
  const w = Array.from(weights);
  const W1 = w.slice(0, 384);
  const B1 = w.slice(384, 408);
  const W2 = w.slice(408, 480);
  const B2 = w.slice(480, 483);
  return `; ============================================================
;  MANAS-T1 · NEURAL INFERENCE — the flagship TENSOR demo
;  MANAS-MLP-1 : 16 -> [24 tanh] -> [3 tanh] -> argmax
;  All Q16.16 fixed point. Every MAC is one QMAC instruction,
;  every activation one TACT. Bit-exact with the TypeScript
;  golden model (proven by the verification suite).
;  Answer: OUT0..OUT2 one-hot, UART "CLASS:d Y:y0,y1,y2".
; ============================================================

        .org 0
start:
  ; ---- layer 1 : H = tanh(W1·X + B1) ----
  LDI  R0, ${MANAS_MEM.W1}
  LDI  R1, ${MANAS_MEM.B1}
  LDI  R2, ${MANAS_MEM.X}
  LDI  R3, ${MANAS_MEM.H}
  LDI  R4, 16
  LDI  R5, 24
  LDI  R6, 1                 ; TANH
  CALL layer
  ; ---- layer 2 : Y = tanh(W2·H + B2) ----
  LDI  R0, ${MANAS_MEM.W2}
  LDI  R1, ${MANAS_MEM.B2}
  LDI  R2, ${MANAS_MEM.H}
  LDI  R3, ${MANAS_MEM.Y}
  LDI  R4, 24
  LDI  R5, 3
  LDI  R6, 1
  CALL layer
${argmaxAndAnswer(true)}
  HALT 0

${layerSub(MAC_MANAS, ACT_MANAS)}

${PRINT_SIGNED}

; ---- the frozen network + input (Q16.16) ----
${words(MANAS_MEM.X, "X_data", input)}
${words(MANAS_MEM.W1, "W1_data", W1)}
${words(MANAS_MEM.B1, "B1_data", B1)}
${words(MANAS_MEM.W2, "W2_data", W2)}
${words(MANAS_MEM.B2, "B2_data", B2)}`;
}

/* ========================================================================== *
 *  2 · SCALAR inference — the same network on the base ISA ONLY
 * ========================================================================== */

const QMUL_SUB = `; ---- qmul_sub : R3 = exact Q16.16 product of R1, R2 (base ISA only) ----
; The same int32 limb algorithm as the QMUL extension, spelled out
; instruction by instruction — the honest CPU cost of ONE fixed-point
; multiply. Preserves R9, R11, R12, R14. Clobbers R1..R8, R10, R13.
; scratch: ${SCALAR_SCRATCH}=a0 +1=a1 +2=b0 +3=b1 +4=p00 +5=p01 +6=p10
;          +7=p11 +8=sLo +9=sHi +10=t +11=corr +12=na +13=nb
qmul_sub:
  LDI  R4, ${SCALAR_SCRATCH}
  MOV  R5, R1
  ANDI R5, R5, 0xFFFF
  ST   R4, 0, R5             ; a0
  MOV  R5, R1
  SHRI R5, R5, 16
  ST   R4, 1, R5             ; a1
  MOV  R5, R2
  ANDI R5, R5, 0xFFFF
  ST   R4, 2, R5             ; b0
  MOV  R5, R2
  SHRI R5, R5, 16
  ST   R4, 3, R5             ; b1
  LD   R6, R4, 0
  LD   R7, R4, 2
  MUL  R5, R6, R7
  ST   R4, 4, R5             ; p00 = a0*b0
  LD   R6, R4, 0
  LD   R7, R4, 3
  MUL  R5, R6, R7
  ST   R4, 5, R5             ; p01 = a0*b1
  LD   R6, R4, 1
  LD   R7, R4, 2
  MUL  R5, R6, R7
  ST   R4, 6, R5             ; p10 = a1*b0
  LD   R6, R4, 1
  LD   R7, R4, 3
  MUL  R5, R6, R7
  ST   R4, 7, R5             ; p11 = a1*b1
  ; cy = ((p01 & 0xFFFF) + (p10 & 0xFFFF)) >= 65536
  LDI  R8, 0                 ; cy = 0
  LD   R6, R4, 5
  ANDI R6, R6, 0xFFFF
  LD   R7, R4, 6
  ANDI R7, R7, 0xFFFF
  ADD  R6, R6, R7
  ${ldi32(13, 65536)}
  CMP  R6, R13
  JLT  qm_nocy
  LDI  R8, 1
qm_nocy:
  LD   R6, R4, 5
  LD   R7, R4, 6
  ADD  R6, R6, R7
  ANDI R6, R6, 0xFFFF
  ST   R4, 8, R6             ; sLo
  LD   R6, R4, 5
  SHRI R6, R6, 16
  LD   R7, R4, 6
  SHRI R7, R7, 16
  ADD  R6, R6, R7
  ADD  R6, R6, R8
  ST   R4, 9, R6             ; sHi
  ; t = (p11 << 16) + (sHi << 16) + sLo + (p00 >>> 16)
  LD   R6, R4, 7
  SHLI R6, R6, 16
  LD   R7, R4, 9
  SHLI R7, R7, 16
  ADD  R6, R6, R7
  LD   R7, R4, 8
  ADD  R6, R6, R7
  LD   R7, R4, 4
  SHRI R7, R7, 16
  ADD  R6, R6, R7
  ST   R4, 10, R6            ; t
  ; na / nb sign flags
  LDI  R6, 0
  ST   R4, 12, R6
  ST   R4, 13, R6
  CMPI R1, 0
  JGE  qm_na_done
  LDI  R6, 1
  ST   R4, 12, R6
qm_na_done:
  CMPI R2, 0
  JGE  qm_nb_done
  LDI  R6, 1
  ST   R4, 13, R6
qm_nb_done:
  ; corr = (na*(R2 & 0xFFFF) + nb*(R1 & 0xFFFF)) & 0xFFFF
  LD   R6, R4, 12
  MOV  R7, R2
  ANDI R7, R7, 0xFFFF
  MUL  R6, R6, R7
  LD   R7, R4, 13
  MOV  R10, R1
  ANDI R10, R10, 0xFFFF
  MUL  R7, R7, R10
  ADD  R6, R6, R7
  ANDI R6, R6, 0xFFFF
  ST   R4, 11, R6            ; corr
  LD   R6, R4, 10
  LD   R7, R4, 11
  SHLI R7, R7, 16
  SUB  R3, R6, R7            ; result = t - (corr << 16)
  RET`;

const SMAC_SUB = `; ---- smac : R3 = saturating R9 + qmul(R1, R2) — the scalar MAC ----
; (nested call: saves/restores R14 — the core has ONE link register)
smac:
  LDI  R13, ${SCALAR_SCRATCH + 43}
  ST   R13, 0, R14           ; save return address
  CALL qmul_sub              ; R3 = prod
  ADD  R5, R9, R3            ; sum = acc + prod (may wrap)
  XOR  R6, R5, R9            ; sum ^ acc
  CMPI R6, 0
  JGE  smac_ok               ; same sign as acc -> no overflow
  XOR  R7, R3, R9            ; prod ^ acc
  CMPI R7, 0
  JLT  smac_ok               ; prod opposite sign to acc -> no overflow
  ; overflow: direction = sign of acc
  CMPI R9, 0
  JGE  smac_posat
  ${ldi32(3, -2147483648)}   ; negative saturation
  JMP  smac_exit
smac_posat:
  ${ldi32(3, 2147483647)}   ; positive saturation
  JMP  smac_exit
smac_ok:
  MOV  R3, R5
smac_exit:
  LDI  R13, ${SCALAR_SCRATCH + 43}
  LD   R14, R13, 0           ; restore return address
  RET`;

const TANH_SUB = `; ---- stanh : R3 = MANAS tanh(R1) — frozen piecewise-quadratic ----
; The same 7-segment polynomial as the TACT extension, in base ISA.
; scratch: ${SCALAR_SCRATCH + 20}=xx +21=aa +22=sgm +23=ca +24=cb +25=cc
;          +26=tt +27=tt2 +28=gbt +29=gg
stanh:
  LDI  R4, ${SCALAR_SCRATCH + 20}
  ST   R4, 0, R1             ; xx
  LDI  R13, ${SCALAR_SCRATCH + 44}
  ST   R13, 0, R14           ; save return address (nested calls below)
  ; aa = |xx|
  CMPI R1, 0
  JGE  ts_aa
  NEG  R1, R1
ts_aa:
  ST   R4, 1, R1             ; aa
  ; aa >= 245760 -> clamp
  LD   R5, R4, 1
  ${ldi32(6, 245760)}
  SUB  R6, R5, R6            ; aa - 245760 (flags)
  JLT  ts_poly
  ${ldi32(3, 65536)}
  LD   R5, R4, 0             ; xx
  CMPI R5, 0
  JGE  ts_ret
  ${ldi32(3, -65536)}
  JMP  ts_ret
ts_poly:
  ; segment select — ascending bounds, first match wins
  LD   R6, R4, 1             ; aa
  LDI  R5, 6                 ; default: last segment
  ${ldi32(7, 32768)}
  SUB  R8, R6, R7
  JLT  ts_s0
  ${ldi32(7, 62259)}
  SUB  R8, R6, R7
  JLT  ts_s1
  ${ldi32(7, 98304)}
  SUB  R8, R6, R7
  JLT  ts_s2
  ${ldi32(7, 137626)}
  SUB  R8, R6, R7
  JLT  ts_s3
  ${ldi32(7, 176947)}
  SUB  R8, R6, R7
  JLT  ts_s4
  ${ldi32(7, 216269)}
  SUB  R8, R6, R7
  JLT  ts_s5
  JMP  ts_coef
ts_s0:
  LDI  R5, 0
  JMP  ts_coef
ts_s1:
  LDI  R5, 1
  JMP  ts_coef
ts_s2:
  LDI  R5, 2
  JMP  ts_coef
ts_s3:
  LDI  R5, 3
  JMP  ts_coef
ts_s4:
  LDI  R5, 4
  JMP  ts_coef
ts_s5:
  LDI  R5, 5
ts_coef:
  ST   R4, 2, R5             ; sgm
  ; default coefficients: segment 6
  ${ldi32(6, 34460)}
  ST   R4, 3, R6
  LDI  R6, -1817
  ST   R4, 4, R6
  LDI  R6, 43
  ST   R4, 5, R6
  LD   R5, R4, 2
  CMPI R5, 5
  JNZ  ts_c4
  ${ldi32(6, 39856)}
  ST   R4, 3, R6
  LDI  R6, -2839
  ST   R4, 4, R6
  LDI  R6, 92
  ST   R4, 5, R6
ts_c4:
  LD   R5, R4, 2
  CMPI R5, 4
  JNZ  ts_c3
  ${ldi32(6, 47455)}
  ST   R4, 3, R6
  LDI  R6, -4967
  ST   R4, 4, R6
  LDI  R6, 242
  ST   R4, 5, R6
ts_c3:
  LD   R5, R4, 2
  CMPI R5, 3
  JNZ  ts_c2
  ${ldi32(6, 56023)}
  ST   R4, 3, R6
  LDI  R6, -8942
  ST   R4, 4, R6
  LDI  R6, 707
  ST   R4, 5, R6
ts_c2:
  LD   R5, R4, 2
  CMPI R5, 2
  JNZ  ts_c1
  ${ldi32(6, 62769)}
  ST   R4, 3, R6
  LDI  R6, -14930
  ST   R4, 4, R6
  LDI  R6, 2061
  ST   R4, 5, R6
ts_c1:
  LD   R5, R4, 2
  CMPI R5, 1
  JNZ  ts_c0
  ${ldi32(6, 65260)}
  ST   R4, 3, R6
  LDI  R6, -20021
  ST   R4, 4, R6
  LDI  R6, 4746
  ST   R4, 5, R6
ts_c0:
  LD   R5, R4, 2
  CMPI R5, 0
  JNZ  ts_havecoef
  ${ldi32(6, 65535)}
  ST   R4, 3, R6
  LDI  R6, -21757
  ST   R4, 4, R6
  LDI  R6, 7648
  ST   R4, 5, R6
ts_havecoef:
  ; tt = qmul(aa, aa)
  LD   R1, R4, 1
  MOV  R2, R1
  CALL qmul_sub
  LDI  R4, ${SCALAR_SCRATCH + 20}
  ST   R4, 6, R3             ; tt
  ; tt2 = qmul(tt, tt)
  MOV  R1, R3
  MOV  R2, R3
  CALL qmul_sub
  LDI  R4, ${SCALAR_SCRATCH + 20}
  ST   R4, 7, R3             ; tt2
  ; gbt = qmul(cb, tt)
  LD   R1, R4, 4
  LD   R2, R4, 6
  CALL qmul_sub
  LDI  R4, ${SCALAR_SCRATCH + 20}
  ST   R4, 8, R3             ; gbt
  ; gct = qmul(cc, tt2)
  LD   R1, R4, 5
  LD   R2, R4, 7
  CALL qmul_sub
  LDI  R4, ${SCALAR_SCRATCH + 20}
  ST   R4, 9, R3             ; gct
  ; gg = ca + gbt + gct
  LD   R5, R4, 3
  LD   R6, R4, 8
  ADD  R5, R5, R6
  LD   R6, R4, 9
  ADD  R5, R5, R6            ; gg
  ; y = qmul(aa, gg)
  LD   R1, R4, 1
  MOV  R2, R5
  CALL qmul_sub
  ; sign: xx < 0 -> negate
  LDI  R4, ${SCALAR_SCRATCH + 20}
  LD   R5, R4, 0
  CMPI R5, 0
  JGE  ts_ret
  NEG  R3, R3
ts_ret:
  LDI  R4, ${SCALAR_SCRATCH + 44}
  LD   R14, R4, 0            ; restore return address
  RET`;

export function scalarInferenceAsm(input: number[], weights: number[] | Int32Array): string {
  const w = Array.from(weights);
  const W1 = w.slice(0, 384);
  const B1 = w.slice(384, 408);
  const W2 = w.slice(408, 480);
  const B2 = w.slice(480, 483);
  return `; ============================================================
;  SCALAR CORE · THE SAME NETWORK, BASE ISA ONLY
;  MANAS-MLP-1 executed by the plain AISC-1 core: every Q16.16
;  multiply spelled out (qmul_sub, ~90 instructions), every tanh
;  a subroutine (stanh). No extensions. This is the honest CPU
;  side of the TENSOR end-card benchmark — same bits, same
;  answer, a very different cycle count.
; ============================================================

        .org 0
start:
  ; ---- layer 1 : H = tanh(W1·X + B1) ----
  LDI  R0, ${MANAS_MEM.W1}
  LDI  R1, ${MANAS_MEM.B1}
  LDI  R2, ${MANAS_MEM.X}
  LDI  R3, ${MANAS_MEM.H}
  LDI  R4, 16
  LDI  R5, 24
  LDI  R6, 1                 ; TANH
  CALL layer
  ; ---- layer 2 : Y = tanh(W2·H + B2) ----
  LDI  R0, ${MANAS_MEM.W2}
  LDI  R1, ${MANAS_MEM.B2}
  LDI  R2, ${MANAS_MEM.H}
  LDI  R3, ${MANAS_MEM.Y}
  LDI  R4, 24
  LDI  R5, 3
  LDI  R6, 1
  CALL layer
${argmaxAndAnswer(false)}
  HALT 0

${layerSub(MAC_SCALAR, ACT_SCALAR)}

${QMUL_SUB}

${SMAC_SUB}

${TANH_SUB}

; ---- the frozen network + input (Q16.16) ----
${words(MANAS_MEM.X, "X_data", input)}
${words(MANAS_MEM.W1, "W1_data", W1)}
${words(MANAS_MEM.B1, "B1_data", B1)}
${words(MANAS_MEM.W2, "W2_data", W2)}
${words(MANAS_MEM.B2, "B2_data", B2)}`;
}

/* ========================================================================== *
 *  3 · THE LEARNING CHIP — canonical per-sample SGD, on-chip
 * ========================================================================== */

export function manasTrainAsm(ds: Dataset, epochs: number, lrQ: number): string {
  const TX = 512; // 48×16 = 768  -> ends 1280
  const TT = 1280; // 48×3 = 144  -> ends 1424
  const TW1 = 1500; // 384
  const TB1 = 1888; // 24
  const TW2 = 1920; // 72
  const TB2 = 1996; // 3
  const TH = 2010; // 24
  const TY = 2040; // 3
  const TS = 2050; // 3 output sensitivities
  const TD = 2060; // 24 hidden deltas
  // scratch: 0=s 1=epoch 2=total 3=j 4=i 5=k 10=e
  const SC = 2100;
  const samples = ds.samples;
  const xs: number[] = [];
  for (let s = 0; s < ds.samples; s++) for (let k = 0; k < ds.dims; k++) xs.push(ds.x[s * ds.dims + k]);
  const ts: number[] = [];
  for (let s = 0; s < ds.samples; s++) for (let j = 0; j < ds.classes; j++) ts.push(ds.t[s * ds.classes + j]);
  return `; ============================================================
;  MANAS-T1 · THE LEARNING CHIP — canonical per-sample SGD
;  The chip initialises its own 483 weights (QRAND), then trains
;  MANAS-MLP-1 from scratch: forward, sensitivities, hidden
;  deltas (pre-update W2), output update, hidden update — every
;  multiply a QMUL, every MAC a QMAC, all Q16.16 integers.
;  Deterministic: retraining on-chip reproduces the shipped
;  frozen weights BIT-EXACTLY. The chip rebuilds its own mind.
;  UART: one line per epoch  "E <epoch> <loss>"
; ============================================================

        .org 0
start:
  ; ---- initialise all 483 weights via the frozen QRAND sequence ----
  ; (flat order W1, B1, W2, B2 — the exact initSeeded() sequence)
  LDI  R0, ${TW1}
  LDI  R1, 384
init_w1:
  XINS QRAND, R2, R2, R2
  ST   R0, 0, R2
  INC  R0
  DEC  R1
  JNZ  init_w1
  LDI  R0, ${TB1}
  LDI  R1, 24
init_b1:
  XINS QRAND, R2, R2, R2
  ST   R0, 0, R2
  INC  R0
  DEC  R1
  JNZ  init_b1
  LDI  R0, ${TW2}
  LDI  R1, 72
init_w2:
  XINS QRAND, R2, R2, R2
  ST   R0, 0, R2
  INC  R0
  DEC  R1
  JNZ  init_w2
  LDI  R0, ${TB2}
  LDI  R1, 3
init_b2:
  XINS QRAND, R2, R2, R2
  ST   R0, 0, R2
  INC  R0
  DEC  R1
  JNZ  init_b2
  ; ---- epochs ----
  LDI  R4, ${SC}
  LDI  R5, 1
  ST   R4, 1, R5             ; epoch = 1
epoch_loop:
  LDI  R5, 0
  ST   R4, 2, R5             ; total = 0
  ST   R4, 0, R5             ; s = 0
sample_loop:
  ; ---- forward : H = tanh(W1·x + B1) ----
  LDI  R0, ${TW1}
  LDI  R1, ${TB1}
  LDI  R10, ${SC}
  LD   R11, R10, 0           ; s
  SHLI R11, R11, 4           ; s*16
  ADDI R11, R11, ${TX}
  MOV  R2, R11               ; SRC = &TX[s*16]
  LDI  R3, ${TH}
  LDI  R4, 16
  LDI  R5, 24
  LDI  R6, 1
  CALL layer
  ; ---- forward : Y = tanh(W2·H + B2) ----
  LDI  R0, ${TW2}
  LDI  R1, ${TB2}
  LDI  R2, ${TH}
  LDI  R3, ${TY}
  LDI  R4, 24
  LDI  R5, 3
  LDI  R6, 1
  CALL layer
  ; ---- sensitivities S[j], loss accumulation ----
  LDI  R4, ${SC}
  LDI  R5, 0
  ST   R4, 3, R5             ; j = 0
sens_loop:
  LD   R11, R4, 3            ; j (kept)
  LDI  R10, ${TY}
  ADD  R10, R10, R11
  LD   R12, R10, 0           ; Y[j] (kept)
  LDI  R10, ${TT}
  LD   R13, R4, 0            ; s
  LDI  R5, 3
  MUL  R13, R13, R5
  ADD  R13, R13, R11
  ADD  R10, R10, R13
  LD   R2, R10, 0            ; t[j]
  SUB  R1, R12, R2           ; e = Y[j] - t[j]
  ST   R4, 10, R1            ; park e
  ; total += qmul(e, e)
  MOV  R2, R1
  XINS QMUL, R3, R1, R2
  LD   R5, R4, 2
  ADD  R5, R5, R3
  ST   R4, 2, R5
  ; dy = 65536 - qmul(Y[j], Y[j])
  MOV  R1, R12
  MOV  R2, R12
  XINS QMUL, R3, R1, R2
  ${ldi32(5, 65536)}
  SUB  R2, R5, R3            ; dy
  ; S[j] = qmul(e, dy)
  LD   R1, R4, 10            ; e
  XINS QMUL, R3, R1, R2
  LDI  R10, ${TS}
  ADD  R10, R10, R11
  ST   R10, 0, R3
  ; j++
  INC  R11
  ST   R4, 3, R11
  CMPI R11, 3
  JLT  sens_loop
  ; ---- hidden deltas D[i] = (1 - h^2)·sum_j QMAC(S[j], W2[j*24+i]) ----
  ; (uses PRE-update W2 — the frozen canonical order)
  LDI  R4, ${SC}
  LDI  R5, 0
  ST   R4, 4, R5             ; i = 0
delta_loop:
  LDI  R9, 0                 ; acc = 0
  LDI  R11, 0                ; j = 0
delta_j:
  LDI  R10, ${SC}
  LD   R13, R10, 4           ; i
  LDI  R10, ${TW2}
  LDI  R6, 24
  MUL  R7, R11, R6           ; j*24
  ADD  R7, R7, R13
  ADD  R10, R10, R7
  LD   R13, R10, 0           ; W2[j*24+i]
  LDI  R10, ${TS}
  ADD  R10, R10, R11
  LD   R12, R10, 0           ; S[j]
  XINS QMAC, R9, R12, R13    ; acc = sat(acc + S[j]·W2[..])
  INC  R11
  CMPI R11, 3
  JLT  delta_j
  ; dh = 65536 - qmul(H[i], H[i])
  LDI  R10, ${SC}
  LD   R11, R10, 4           ; i
  LDI  R10, ${TH}
  ADD  R10, R10, R11
  LD   R12, R10, 0           ; H[i]
  MOV  R1, R12
  MOV  R2, R12
  XINS QMUL, R3, R1, R2
  ${ldi32(13, 65536)}
  SUB  R13, R13, R3          ; dh
  ; D[i] = qmul(dh, acc)
  MOV  R1, R13
  MOV  R2, R9
  XINS QMUL, R3, R1, R2
  LDI  R10, ${TD}
  LDI  R4, ${SC}
  LD   R11, R4, 4
  ADD  R10, R10, R11
  ST   R10, 0, R3
  ; i++
  INC  R11
  ST   R4, 4, R11
  CMPI R11, 24
  JLT  delta_loop
  ; ---- output updates ----
  ; B2[j] -= qmul(lr, S[j]);  W2[j*24+i] -= qmul(lr, qmul(S[j], H[i]))
  LDI  R4, ${SC}
  LDI  R5, 0
  ST   R4, 3, R5             ; j = 0
oup_j:
  LD   R11, R4, 3            ; j
  LDI  R10, ${TS}
  ADD  R10, R10, R11
  LD   R1, R10, 0            ; S[j]
  LDI  R2, ${lrQ}
  XINS QMUL, R3, R1, R2
  LDI  R10, ${TB2}
  ADD  R10, R10, R11
  LD   R5, R10, 0
  SUB  R5, R5, R3
  ST   R10, 0, R5            ; B2[j] updated
  LDI  R5, 0
  ST   R4, 4, R5             ; i = 0
oup_i:
  ; prod = qmul(S[j], H[i])
  LDI  R10, ${TS}
  LD   R11, R4, 3
  ADD  R10, R10, R11
  LD   R1, R10, 0            ; S[j]
  LDI  R10, ${TH}
  LD   R11, R4, 4
  ADD  R10, R10, R11
  LD   R2, R10, 0            ; H[i]
  XINS QMUL, R3, R1, R2
  ; upd = qmul(lr, prod)
  MOV  R1, R3
  LDI  R2, ${lrQ}
  XINS QMUL, R3, R1, R2
  ; W2[j*24+i] -= upd
  LDI  R10, ${TW2}
  LD   R11, R4, 3
  LDI  R5, 24
  MUL  R12, R11, R5          ; j*24
  LD   R13, R4, 4
  ADD  R12, R12, R13
  ADD  R10, R10, R12
  LD   R5, R10, 0
  SUB  R5, R5, R3
  ST   R10, 0, R5
  LD   R11, R4, 4
  INC  R11
  ST   R4, 4, R11
  CMPI R11, 24
  JLT  oup_i
  LD   R11, R4, 3
  INC  R11
  ST   R4, 3, R11
  CMPI R11, 3
  JLT  oup_j
  ; ---- hidden updates ----
  ; B1[i] -= qmul(lr, D[i]);  W1[i*16+k] -= qmul(lr, qmul(D[i], x[k]))
  LDI  R4, ${SC}
  LDI  R5, 0
  ST   R4, 4, R5             ; i = 0
hup_i:
  LDI  R10, ${TD}
  LD   R11, R4, 4
  ADD  R10, R10, R11
  LD   R1, R10, 0            ; D[i]
  LDI  R2, ${lrQ}
  XINS QMUL, R3, R1, R2
  LDI  R10, ${TB1}
  LD   R11, R4, 4
  ADD  R10, R10, R11
  LD   R5, R10, 0
  SUB  R5, R5, R3
  ST   R10, 0, R5            ; B1[i] updated
  LDI  R5, 0
  ST   R4, 5, R5             ; k = 0
hup_k:
  ; prod = qmul(D[i], x[s*16+k])
  LDI  R10, ${TD}
  LD   R11, R4, 4
  ADD  R10, R10, R11
  LD   R1, R10, 0            ; D[i]
  LDI  R10, ${TX}
  LD   R11, R4, 0            ; s
  SHLI R11, R11, 4
  LD   R12, R4, 5
  ADD  R11, R11, R12
  ADD  R10, R10, R11
  LD   R2, R10, 0            ; x[k]
  XINS QMUL, R3, R1, R2
  MOV  R1, R3
  LDI  R2, ${lrQ}
  XINS QMUL, R3, R1, R2      ; upd = lr·prod
  LDI  R10, ${TW1}
  LD   R11, R4, 4
  SHLI R11, R11, 4           ; i*16
  LD   R12, R4, 5
  ADD  R11, R11, R12
  ADD  R10, R10, R11
  LD   R5, R10, 0
  SUB  R5, R5, R3
  ST   R10, 0, R5
  LD   R11, R4, 5
  INC  R11
  ST   R4, 5, R11
  CMPI R11, 16
  JLT  hup_k
  LD   R11, R4, 4
  INC  R11
  ST   R4, 4, R11
  CMPI R11, 24
  JLT  hup_i
  ; ---- next sample ----
  LDI  R4, ${SC}
  LD   R5, R4, 0
  INC  R5
  ST   R4, 0, R5
  CMPI R5, ${samples}
  JLT  sample_loop
  ; ---- epoch done : emit "E <epoch> <loss>" ----
  LDI  R1, 69                ; 'E'
  TXP  R1
  LDI  R1, 32                ; ' '
  TXP  R1
  LDI  R4, ${SC}
  LD   R1, R4, 1
  CALL print_signed
  LDI  R1, 32
  TXP  R1
  LDI  R4, ${SC}
  LD   R1, R4, 2
  LDI  R2, ${samples * 3}
  DIV  R1, R1, R2            ; loss = total / (samples*3)
  CALL print_signed
  LDI  R1, 10                ; '\\n'
  TXP  R1
  LDI  R4, ${SC}
  LD   R5, R4, 1
  INC  R5
  ST   R4, 1, R5
  CMPI R5, ${epochs + 1}
  JLT  epoch_loop
  HALT 0

${layerSub(MAC_MANAS, ACT_MANAS)}

${PRINT_SIGNED}

; ---- the deterministic dataset (Q16.16) ----
${words(TX, "TX_data", xs)}
${words(TT, "TT_data", ts)}`;
}

/* ========================================================================== *
 *  The end-card benchmark — SAME network, THREE machines, honest numbers
 * ========================================================================== */

export interface TensorBenchRow {
  name: string;
  cycles: number;
  instrs: number;
  energyNj: number;
}

export interface TensorBenchResult {
  scalar: TensorBenchRow;
  manas: TensorBenchRow;
  engine: { cycles: number; energyNj: number; macs: number };
  speedup: number;
  energyRatio: number;
  outputsMatch: boolean;
  goldenOutput: number[];
}

/** Run the frozen network on the scalar core, on MANAS-T1, and price the
 *  block-level engine — every cycle counted, every joule priced. */
export function tensorBench(input: number[], model: {
  weights: Int32Array;
  layers: { kind: string; in?: number; out?: number; act?: number | "none" }[];
}, manasChipExtNames: Map<string, number>, manasChipFactory: () => any, pragatiChip: any, engineReportFn: (m: any) => { engineCycles: number; engineEnergy: number; macs: number }): TensorBenchResult {
  const asmM = manasInferenceAsm(input, model.weights);
  const asmS = scalarInferenceAsm(input, model.weights);
  const rM = assemble(asmM, manasChipExtNames);
  const rS = assemble(asmS);
  if (!rM.ok || !rS.ok) throw new Error("tensorBench: assembly failed");
  const mM = new Machine(manasChipFactory());
  mM.load(rM.image, rM.entryAddr);
  const mS = new Machine(pragatiChip);
  mS.load(rS.image, rS.entryAddr);
  while (mM.state === "running") mM.runBatch(200000);
  while (mS.state === "running") mS.runBatch(200000);
  const yM = [mM.mem[MANAS_MEM.Y], mM.mem[MANAS_MEM.Y + 1], mM.mem[MANAS_MEM.Y + 2]];
  const yS = [mS.mem[MANAS_MEM.Y], mS.mem[MANAS_MEM.Y + 1], mS.mem[MANAS_MEM.Y + 2]];
  const eng = engineReportFn(model);
  return {
    scalar: { name: "AISC-1 scalar core (base ISA)", cycles: mS.cycle, instrs: mS.instrRetired, energyNj: Math.round(mS.ereg * 100) / 100 },
    manas: { name: "MANAS-T1 tensor extension pack", cycles: mM.cycle, instrs: mM.instrRetired, energyNj: Math.round(mM.ereg * 100) / 100 },
    engine: { cycles: eng.engineCycles, energyNj: eng.engineEnergy, macs: eng.macs },
    speedup: Math.round((mS.cycle / mM.cycle) * 100) / 100,
    energyRatio: Math.round((mS.ereg / mM.ereg) * 100) / 100,
    outputsMatch: yM[0] === yS[0] && yM[1] === yS[1] && yM[2] === yS[2],
    goldenOutput: yM,
  };
}
