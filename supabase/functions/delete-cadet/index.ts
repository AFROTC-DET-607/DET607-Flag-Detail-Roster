import { createClient } from "npm:@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "https://det607flagdetail.com",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};
const respond = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers });

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return respond({ error: "POST required" }, 405);
  if (Number(request.headers.get("content-length") || 0) > 2_000) return respond({ error: "Request payload is too large" }, 413);

  try {
    const authorization = request.headers.get("Authorization");
    if (!authorization) return respond({ error: "Sign-in is required" }, 401);
    const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY");
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}") as Record<string, string>;
    const serviceKey = Object.values(secretKeys).find(value => typeof value === "string") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !serviceKey) return respond({ error: "Account service is not configured" }, 500);

    const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } } });
    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) return respond({ error: "Invalid session" }, 401);
    const { data: caller, error: callerError } = await userClient.rpc("get_my_profile").maybeSingle();
    if (callerError) return respond({ error: "Administrator access could not be verified" }, 500);
    if (!caller?.active || caller.admin_level !== "SUPER_ADMIN") return respond({ error: "Super Admin access is required" }, 403);

    let body: { cadetId?: unknown };
    try { body = await request.json(); } catch { return respond({ error: "A valid JSON request is required" }, 400); }
    const cadetId = typeof body.cadetId === "string" ? body.cadetId : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cadetId) || cadetId === user.id) {
      return respond({ error: "Choose another valid roster account" }, 400);
    }

    const admin = createClient(url, serviceKey);
    const { error: profileError } = await userClient.rpc("super_admin_remove_cadet", { target_id: cadetId });
    if (profileError) return respond({ error: profileError.message }, 500);
    const removedEmail = `removed-${cadetId}@deleted.det607flagdetail.invalid`;
    const { error: authError } = await admin.auth.admin.updateUserById(cadetId, { email: removedEmail, ban_duration: "876000h" });
    if (authError) return respond({ error: `Roster access was removed, but the sign-in account could not be disabled: ${authError.message}` }, 500);
    return respond({ ok: true });
  } catch (error) {
    console.error("Cadet removal failed", error);
    return respond({ error: "The roster account could not be removed. Try again or contact the Super Admin." }, 500);
  }
});
