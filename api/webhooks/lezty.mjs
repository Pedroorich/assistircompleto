import webhook from "../../lib/webhook.js";

export async function POST(request) {
  const rawBody = Buffer.from(await request.arrayBuffer());
  const result = await webhook.handleLeztyWebhook({
    method: "POST",
    headers: request.headers,
    rawBody,
  });

  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
