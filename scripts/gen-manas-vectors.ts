/** Golden self-cert vectors for MANAS-T1 — printed from the TS kernel. */
import { qmul, qmac, manasTanh, manasSigmoid, reluQ, initSeeded, qrandOf, lcgStep, QRAND_SEED, Q_ONE } from "../src/lib/gsic/tensor";

const v = (name: string, rs: number, rt: number, got: number) =>
  console.log(`        ${name} (${rs}, ${rt}) => ${got};`);

console.log("-- QMUL --");
v("QMUL", 2 * Q_ONE, 3 * Q_ONE, qmul(2 * Q_ONE, 3 * Q_ONE));
v("QMUL", 1, -1, qmul(1, -1));
v("QMUL", -65536, 65536, qmul(-65536, 65536));
v("QMUL", 12345, -6789, qmul(12345, -6789));
v("QMUL", 2147483647, 3, qmul(2147483647, 3));
console.log("-- QMAC (rd starts 0; saturation paths) --");
v("QMAC", 2 * Q_ONE, 3 * Q_ONE, qmac(0, 2 * Q_ONE, 3 * Q_ONE));
v("QMAC", 2147483647, 65536, qmac(2147483647, 65536, 65536));
v("QMAC", -2147483648, -65536, qmac(-2147483648, -65536, -65536));
console.log("-- TACT --");
v("TACT", 0, 0, reluQ(0));
v("TACT", -65536, 0, reluQ(-65536));
v("TACT", 65536, 0, reluQ(65536));
v("TACT", 65536, 1, manasTanh(65536));
v("TACT", -131072, 1, manasTanh(-131072));
v("TACT", 0, 1, manasTanh(0));
v("TACT", 98304, 1, manasTanh(98304));
v("TACT", 65536, 2, manasSigmoid(65536));
v("TACT", -131072, 2, manasSigmoid(-131072));
console.log("-- QRAND (fresh machine: first value of the frozen sequence) --");
const s1 = lcgStep(QRAND_SEED);
v("QRAND", 0, 0, qrandOf(s1));
console.log("-- initSeeded first 4 (for on-chip init twin check) --");
console.log(JSON.stringify(Array.from(initSeeded(4))));
