import { NextResponse } from "next/server";
import type { Artist } from "../../api";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const term = typeof body?.term === "string" ? body.term.trim() : "";
  if (!term || term.length > 120) {
    return NextResponse.json({ detail: "Enter an artist name." }, { status: 400 });
  }

  const query = new URLSearchParams({ term, entity: "musicArtist", limit: "5" });
  try {
    const response = await fetch("https://itunes.apple.com/search?" + query, {
      next: { revalidate: 3600 }, signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("Catalog unavailable");
    const { results } = await response.json();
    const unique = new Map<string, Artist>();
    for (const result of results) {
      const name = result.artistName?.trim();
      if (!name || name.length > 120 || unique.has(name.toLowerCase())) continue;
      unique.set(name.toLowerCase(), {
        name,
        genre: typeof result.primaryGenreName === "string" ? result.primaryGenreName : "",
      });
    }
    return NextResponse.json({ artists: [...unique.values()] });
  } catch {
    return NextResponse.json({ detail: "Artist search is unavailable. Retry or enter the name manually." }, { status: 502 });
  }
}
