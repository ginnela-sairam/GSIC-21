"use client";

/**
 * GSIC-21 Foundry · Virtual Pin Board (Iteration 2: bank-aware)
 * The chip's window to the physical world. Chips define named pin banks
 * (e.g. sensors[4], actuators[6]) — the board renders one labelled group
 * per bank, so the user always sees the chip's actual pin geometry.
 */

import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface PinBoardProps {
  pinsIn: number;
  pinsOut: number;
  onToggle: (pin: number) => void;
  /** Chip geometry — when absent, a 32/32 anonymous board is rendered. */
  banksIn?: { name: string; count: number }[];
  banksOut?: { name: string; count: number }[];
  countIn?: number;
  countOut?: number;
}

function PinBit({
  index,
  on,
  kind,
  bank,
  onToggle,
}: {
  index: number;
  on: boolean;
  kind: "in" | "out";
  bank?: string;
  onToggle?: () => void;
}) {
  if (kind === "in") {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onToggle}
            aria-pressed={on}
            aria-label={`Input pin ${index}${bank ? ` (${bank})` : ""}, currently ${on ? "high" : "low"}`}
            className={cn(
              "flex h-11 w-11 touch-manipulation flex-col items-center justify-center rounded-md border text-[10px] font-semibold transition-all",
              on
                ? "border-emerald-400/80 bg-emerald-500/20 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.35)]"
                : "border-border bg-zinc-900 text-zinc-500 hover:border-emerald-500/40 hover:text-zinc-300"
            )}
          >
            <span className="text-[9px] leading-none opacity-70">IN</span>
            <span className="text-sm leading-tight tabular-nums">{index}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="text-xs">
          IN{index}{bank ? ` · ${bank}` : ""} · click to drive {on ? "low (0)" : "high (1)"}
        </TooltipContent>
      </Tooltip>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          role="status"
          aria-label={`Output pin ${index}${bank ? ` (${bank})` : ""}, currently ${on ? "high" : "low"}`}
          className={cn(
            "flex h-11 w-11 flex-col items-center justify-center rounded-md border text-[10px] font-semibold transition-all",
            on
              ? "border-amber-400/80 bg-amber-500/20 text-amber-300 shadow-[0_0_14px_rgba(245,158,11,0.45)]"
              : "border-border bg-zinc-900 text-zinc-600"
          )}
        >
          <span className="text-[9px] leading-none opacity-70">OUT</span>
          <span className="text-sm leading-tight tabular-nums">{index}</span>
        </div>
      </TooltipTrigger>
      <TooltipContent side="top" className="text-xs">
        OUT{index}{bank ? ` · ${bank}` : ""} · {on ? "HIGH (1)" : "LOW (0)"}
      </TooltipContent>
    </Tooltip>
  );
}

/** Render one bank group, or a legacy anonymous full-width row. */
function BankGroup({
  kind,
  name,
  start,
  count,
  pins,
  onToggle,
}: {
  kind: "in" | "out";
  name: string | null;
  start: number;
  count: number;
  pins: number;
  onToggle?: (pin: number) => void;
}) {
  return (
    <div className={cn(count > 8 && "sm:col-span-2")}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <p className="truncate font-mono text-[11px] tracking-wide text-zinc-400">
          {name ? (
            <>
              <span className={kind === "in" ? "text-emerald-400" : "text-amber-400"}>{name}</span>
              <span className="text-zinc-600">[{count}]</span>
            </>
          ) : (
            <span className="text-zinc-500">bank</span>
          )}
        </p>
        <p className="font-mono text-[10px] text-zinc-600">
          {kind === "in" ? "IN" : "OUT"}
          {start}..{kind === "in" ? "IN" : "OUT"}
          {start + count - 1}
        </p>
      </div>
      <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
        {Array.from({ length: count }, (_, i) => (
          <PinBit
            key={start + i}
            index={start + i}
            kind={kind}
            bank={name ?? undefined}
            on={((pins >>> (start + i)) & 1) === 1}
            onToggle={kind === "in" && onToggle ? () => onToggle(start + i) : undefined}
          />
        ))}
      </div>
    </div>
  );
}

export function PinBoard({
  pinsIn,
  pinsOut,
  onToggle,
  banksIn,
  banksOut,
  countIn,
  countOut,
}: PinBoardProps) {
  // Derive geometry: named banks when the chip provides them.
  const inBanks: { name: string | null; start: number; count: number }[] = [];
  const outBanks: { name: string | null; start: number; count: number }[] = [];

  if (banksIn && banksIn.length > 0) {
    let cursor = 0;
    for (const b of banksIn) {
      inBanks.push({ name: b.name, start: cursor, count: b.count });
      cursor += b.count;
    }
  } else {
    inBanks.push({ name: null, start: 0, count: countIn ?? 32 });
  }

  if (banksOut && banksOut.length > 0) {
    let cursor = 0;
    for (const b of banksOut) {
      outBanks.push({ name: b.name, start: cursor, count: b.count });
      cursor += b.count;
    }
  } else {
    outBanks.push({ name: null, start: 0, count: countOut ?? 32 });
  }

  const totalIn = inBanks.reduce((s, b) => s + b.count, 0);
  const totalOut = outBanks.reduce((s, b) => s + b.count, 0);

  return (
    <TooltipProvider delayDuration={200}>
      <div className="space-y-4">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
              Input Banks · the world speaks
            </p>
            <p className="font-mono text-xs text-zinc-500">
              0x{(pinsIn >>> 0).toString(16).padStart(8, "0")}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {inBanks.map((b, i) => (
              <BankGroup key={`in-${b.name ?? i}`} kind="in" name={b.name} start={b.start} count={b.count} pins={pinsIn} onToggle={onToggle} />
            ))}
          </div>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">
              Output Banks · the chip answers
            </p>
            <p className="font-mono text-xs text-zinc-500">
              0x{(pinsOut >>> 0).toString(16).padStart(8, "0")}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {outBanks.map((b, i) => (
              <BankGroup key={`out-${b.name ?? i}`} kind="out" name={b.name} start={b.start} count={b.count} pins={pinsOut} />
            ))}
          </div>
        </div>
        <p className="font-mono text-[10px] text-zinc-600">
          {totalIn} in · {totalOut} out — pin geometry is defined by the chip (GSL)
        </p>
      </div>
    </TooltipProvider>
  );
}
