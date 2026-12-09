# Contributing to GSIC-21

**GSIC-21 is a gift to humanity — and you are invited to help build it.**

First: read the [README](README.md) and the
[21-Iteration Master Plan](docs/MASTER-PLAN-21.md) to understand where we are
and where we're going. Then dive in — no permission needed, ever.

## Ways to Contribute

### Everyone
- **Write GASM programs** — demos, algorithms, games, teaching examples. Submit them
  to `src/lib/gsic/programs.ts`.
- **Report bugs** — assembler messages, simulator behavior, UI issues. Open an issue
  with the GASM source and what happened vs. what you expected.
- **Teach with it** — use GSIC-21 in a class, workshop, or video. Tell us what was
  confusing; education feedback shapes the roadmap.
- **Translate** — docs, UI strings, and lesson materials for your language community.

### Engineers
- **Core** (assembler, simulator, ISA): the single source of truth is
  `src/lib/gsic/isa-spec.ts`. Any ISA change must update that file first — the
  assembler, simulator, disassembler and docs all derive from it.
- **Foundry UI** (`src/components/gsic/`): keep it fast, accessible, and beautiful.
- **Verification**: every change must keep `bun scripts/test-gsic.ts` green (40 checks).
  New features need new checks. Determinism is sacred — never break it.
- **Docs**: clarity is a feature.

### Designers & Teachers
- Lesson plans, visual language, examples that make an 18-year-old fall in love
  with computer architecture.

## Ground Rules

1. **Free forever.** Everything lands under Apache-2.0. No exceptions.
2. **Determinism is sacred.** Same program → same cycles → same energy. Always.
3. **The ISA freezes, chips evolve.** Base instructions never change semantics;
   growth happens through XINS extensions and chip definitions.
4. **Be kind.** GSIC-21 belongs to everyone — newcomers especially.
5. **Credit is earned automatically.** Add yourself to `AUTHORS` in your PR.

## Development Setup

```bash
bun install
bun run dev              # http://localhost:3000
bun run lint             # must pass
bun scripts/test-gsic.ts # must pass (40 checks)
```

## Pull Requests

1. Fork, branch (`feat/my-thing`), commit.
2. Ensure `bun run lint` and `bun scripts/test-gsic.ts` pass.
3. Describe what changed and why. Link issues.
4. Add yourself to `AUTHORS`.

Welcome aboard. Let's build the silicon cloud together.
