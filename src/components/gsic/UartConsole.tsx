"use client";

/**
 * GSIC-21 Foundry · UART Console
 * The chip's serial stream: bytes the chip transmits appear here;
 * what the user types is fed to the chip's RX stream.
 */

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CornerDownLeft, Send, Terminal } from "lucide-react";

interface UartConsoleProps {
  log: string;
  onSend: (text: string) => void;
  onSendNewline: () => void;
}

export function UartConsole({ log, onSend, onSendNewline }: UartConsoleProps) {
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log]);

  const submit = () => {
    if (draft.length === 0) return;
    onSend(draft);
    setDraft("");
  };

  return (
    <div className="flex h-full min-h-[14rem] flex-col gap-2">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-emerald-400">
          <Terminal className="h-3.5 w-3.5" aria-hidden />
          UART Stream
        </p>
        <p className="font-mono text-[10px] text-zinc-600">
          TX/RX · 8-bit bytes · FIFO 1024
        </p>
      </div>
      <div
        ref={scrollRef}
        role="log"
        aria-label="UART output"
        className="min-h-[8rem] flex-1 resize-none overflow-y-auto rounded-md border border-border bg-zinc-950 px-3 py-2 font-mono text-[13px] leading-relaxed text-emerald-300 whitespace-pre-wrap break-words"
      >
        {log.length > 0 ? log : <span className="text-zinc-600">— chip output will appear here —</span>}
      </div>
      <div className="flex items-center gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="type to feed the chip's RX stream…"
          aria-label="UART input"
          className="border-border bg-zinc-950 font-mono text-emerald-100"
        />
        <Button
          size="sm"
          variant="outline"
          onClick={submit}
          className="border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200"
          aria-label="Send text to chip"
        >
          <Send className="h-4 w-4" aria-hidden />
          <span className="hidden sm:inline">Send</span>
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={onSendNewline}
          className="border-border text-zinc-400 hover:bg-zinc-800"
          aria-label="Send newline byte to chip"
          title="Send newline (LF)"
        >
          <CornerDownLeft className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
