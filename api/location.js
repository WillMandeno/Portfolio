/**
 * The city I am in now, for the globe on the contact screen. A job on my Mac writes it to the
 * site's Vercel Edge Config store; this reads it back. Only the city is ever stored, never an exact position.
 */
export async function GET() {
  const headers = { "cache-control": "public, max-age=0, s-maxage=600, stale-while-revalidate=86400" };
  try {
    // Vercel renamed Edge Config to Global Config; the connection string may be under either name.
    const store = new URL(process.env.EDGE_CONFIG ?? process.env.GLOBAL_CONFIG);
    const response = await fetch(`${store.origin}${store.pathname}/item/location?token=${store.searchParams.get("token")}`);
    if (!response.ok) throw new Error(`Edge Config answered ${response.status}`);
    const { city, country, lon, lat, updated } = await response.json();
    const valid =
      typeof city === "string" && city.length > 0 && city.length <= 60 &&
      Number.isFinite(lon) && Math.abs(lon) <= 180 && Number.isFinite(lat) && Math.abs(lat) <= 90;
    if (!valid) throw new Error("Stored location is malformed");
    return Response.json({ city, country, lon, lat, updated }, { headers });
  } catch {
    return Response.json(null, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
