import { NextResponse } from "next/server";

const error = (detail: string, status: number) => NextResponse.json({ detail }, { status });

export function GET() {
  return NextResponse.json({ enabled: !!process.env.LASTFM_API_KEY });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (typeof body?.username !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(body.username)) {
    return error("Enter a Last.fm username.", 400);
  }
  const key = process.env.LASTFM_API_KEY;
  if (!key) return error("Username lookup needs a Last.fm API key on this server. Import a CSV instead.", 503);

  const query = new URLSearchParams({
    method: "user.gettopartists", user: body.username, period: "3month",
    api_key: key, format: "json", limit: "5",
  });
  try {
    const response = await fetch("https://ws.audioscrobbler.com/2.0/?" + query, {
      cache: "no-store", signal: AbortSignal.timeout(8000),
      headers: { "User-Agent": "Wingman/1.0 (https://github.com/kushh-mi/wingman)" },
    });
    const data = await response.json();
    if (data.error === 6 || response.status === 404) return error("Check your Last.fm username.", 404);
    const artists = data.topartists?.artist;
    if (!response.ok || !Array.isArray(artists)) return error("Last.fm couldn’t load this library. Try a CSV.", 502);
    const names = artists.map(a => a?.name).filter(name =>
      typeof name === "string" && name.trim() && name.length <= 120
    ).slice(0, 5);
    if (!names.length) return error("No artists in the last three months. Try a listening history CSV.", 422);
    return NextResponse.json({ artists: names });
  } catch {
    return error("Last.fm didn’t respond. Retry or import a CSV.", 502);
  }
}
