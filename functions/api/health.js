
export async function onRequestGet() {
  return new Response(
    JSON.stringify({
      ok: true,
      name: "WH AI TRADING",
      status: "ONLINE",
      server: "Cloudflare Pages Functions",
      timestamp: new Date().toISOString(),
      message: "WH AI TRADING backend is running successfully."
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store"
      }
    }
  );
}
