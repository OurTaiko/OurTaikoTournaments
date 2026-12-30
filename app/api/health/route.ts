import { db } from "@/lib/store";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    await db().ping();
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    // The container health check only sees 503; leave the cause (path, permissions, schema) in the log.
    console.error("Database unavailable:", error instanceof Error ? error.message : "Unknown");
    return Response.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
