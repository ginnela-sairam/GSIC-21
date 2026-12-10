import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ user: string; chip: string }> }
) {
  const { user, chip } = await context.params;
  const safeUser = escapeXml(user.replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 32) || "sairam");
  const safeChip = escapeXml(chip.replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 48) || "pragati-primary-64");

  const leftText = `GSIC-21 · ${safeUser}/${safeChip}`;
  const rightText = "GCONF-3.0 20/20 PASS";

  const leftWidth = Math.max(130, leftText.length * 6.8 + 22);
  const rightWidth = 148;
  const totalWidth = Math.round(leftWidth + rightWidth);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="24" role="img" aria-label="${leftText}: ${rightText}">
  <linearGradient id="s" x2="0" y2="100%">
    <stop offset="0" stop-color="#fff" stop-opacity=".08"/>
    <stop offset="1" stop-opacity=".15"/>
  </linearGradient>
  <clipPath id="r"><rect width="${totalWidth}" height="24" rx="4" fill="#fff"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${Math.round(leftWidth)}" height="24" fill="#09090b"/>
    <rect x="${Math.round(leftWidth)}" width="${rightWidth}" height="24" fill="#059669"/>
    <rect width="${totalWidth}" height="24" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11" font-weight="700">
    <text x="${Math.round(leftWidth / 2)}" y="16" fill="#e4e4e7">${leftText}</text>
    <text x="${Math.round(leftWidth + rightWidth / 2)}" y="16" fill="#052e16">${rightText}</text>
  </g>
</svg>`;

  return new NextResponse(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
