// room-stats: total players, total runs, the best time and the last 5 finishers in one call.
// Reads only what the public can already read (the runs table and the room_counts function), with the project's anon key.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
  const [counts, last] = await Promise.all([
    sb.rpc("room_counts"),
    sb.from("runs").select("nickname,time_ms,created_at").eq("course", "haruna-sprint").order("created_at", { ascending: false }).limit(5),
  ]);
  if (counts.error || last.error) return new Response(JSON.stringify({ error: (counts.error || last.error)!.message }), { status: 500, headers: { ...cors, "Content-Type": "application/json" } });
  const c = counts.data as Record<string, number | null>;
  const body = { players: c.players_total, runs: c.runs, best_ms: c.best_ms, last5: last.data };
  return new Response(JSON.stringify(body), { headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
});
