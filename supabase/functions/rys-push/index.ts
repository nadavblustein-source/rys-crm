// Sends a phone notification to the people tagged (@נדב / @רון) in a new update.
// Called by the app right after it posts the update. VAPID keys live in rys_push_keys (RLS, no policies: service role only).
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const plain = (h: string) => (h || "").replace(/<br\s*\/?>|<\/p>/gi, " ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization") ?? "";
  const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await user.auth.getUser(auth.replace(/^Bearer /, ""));
  if (!u?.user) return json({ error: "auth" }, 401);
  const { data: member } = await user.rpc("rys_is_member");
  if (!member) return json({ error: "forbidden" }, 403);
  let id: number;
  try { id = Number((await req.json()).update_id); } catch { return json({ error: "bad request" }, 400); }

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: upd } = await db.from("rys_updates").select("id,item_id,body,creator_name,created_at").eq("id", id).maybeSingle();
  if (!upd) return json({ sent: 0 });
  if (Date.now() - new Date(upd.created_at).getTime() > 10 * 60 * 1000) return json({ sent: 0 }); // only fresh updates
  const ids = [...upd.body.matchAll(/data-mention-id="(\d+)"/g)].map((m) => m[1]);
  if (!ids.length) return json({ sent: 0 });
  const { data: members } = await db.from("rys_members").select("user_id,person_id").in("person_id", ids);
  const to = (members ?? []).map((m) => m.user_id).filter((x) => x && x !== u.user.id);
  if (!to.length) return json({ sent: 0 });
  const [{ data: subs }, { data: keys }, { data: item }] = await Promise.all([
    db.from("rys_push_subs").select("endpoint,sub").in("user_id", to),
    db.from("rys_push_keys").select("public_key,private_key").eq("id", 1).single(),
    db.from("rys_items").select("id,name,parent_item_id").eq("id", upd.item_id).maybeSingle(),
  ]);
  if (!subs?.length || !keys) return json({ sent: 0 });
  webpush.setVapidDetails("https://nadavblustein-source.github.io/rys-crm/", keys.public_key, keys.private_key);
  const payload = JSON.stringify({ title: `${upd.creator_name || "עדכון"} תייג/ה אותך${item ? " · " + item.name : ""}`, body: plain(upd.body).slice(0, 180), item: item?.id ?? null });
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try { await webpush.sendNotification(s.sub, payload, { TTL: 86400 }); sent++; }
    catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) await db.from("rys_push_subs").delete().eq("endpoint", s.endpoint); else console.error(e); }
  }));
  return json({ sent });
});
