import { createClient } from "npm:@supabase/supabase-js@2";

const headers = { "Access-Control-Allow-Origin": "https://det607flagdetail.com", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Content-Type": "application/json" };
const reply = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers });
const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return reply({ error: "POST required" }, 405);
  if (Number(request.headers.get("content-length") || 0) > 8_000) return reply({ error: "Invitation payload is too large" }, 413);
  try {
    const authorization = request.headers.get("Authorization");
    if (!authorization) return reply({ error: "Sign-in is required" }, 401);
    const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY");
    const secrets = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}") as Record<string, string>;
    const serviceKey = Object.values(secrets).find(value => typeof value === "string") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !serviceKey) return reply({ error: "Invitation service is not configured" }, 500);
    const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } } });
    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) return reply({ error: "Invalid session" }, 401);
    const { data: caller, error: callerError } = await userClient.rpc("get_my_profile").maybeSingle();
    if (callerError) return reply({ error: "Administrator access could not be verified" }, 500);
    if (!caller?.active || !["ADMIN", "SUPER_ADMIN"].includes(caller.admin_level)) return reply({ error: "Administrator access is required" }, 403);

    let body: { fullName?: unknown; email?: unknown; cadetType?: unknown };
    try { body = await request.json(); } catch { return reply({ error: "A valid JSON invitation is required" }, 400); }
    const fullName = String(body.fullName || "").trim();
    const normalizedEmail = String(body.email || "").trim().toLowerCase();
    const cadetType = String(body.cadetType || "");
    if (!fullName || fullName.length > 120 || normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || !["GMC", "POC", "CADRE"].includes(cadetType)) {
      return reply({ error: "Enter a name (120 characters max), valid email, and classification" }, 400);
    }

    const { data: existingProfile } = await userClient.from("profiles").select("id").eq("email", normalizedEmail).maybeSingle();
    const admin = createClient(url, serviceKey);
    let inviteResult = await admin.auth.admin.generateLink({
      type: existingProfile ? "recovery" : "invite", email: normalizedEmail,
      options: { redirectTo: "https://det607flagdetail.com/?invite=1", data: { full_name: fullName } },
    });
    if (inviteResult.error?.message.toLowerCase().includes("already registered")) {
      inviteResult = await admin.auth.admin.generateLink({ type: "recovery", email: normalizedEmail, options: { redirectTo: "https://det607flagdetail.com/?invite=1" } });
    }
    const { data: invited, error: inviteError } = inviteResult;
    if (inviteError || !invited.user || !invited.properties?.action_link) return reply({ error: inviteError?.message || "Invite could not be created" }, 400);
    const { error: profileError } = await userClient.rpc("admin_create_invited_cadet_profile", {
      target_id: invited.user.id, new_name: fullName, new_email: normalizedEmail, new_cadet_type: cadetType,
    });
    if (profileError) return reply({ error: profileError.message }, 500);

    const properties = invited.properties as Record<string, unknown>;
    const tokenHash = typeof properties.hashed_token === "string" ? properties.hashed_token : "";
    const verificationType = properties.verification_type === "recovery" ? "recovery" : "invite";
    const setupLink = tokenHash
      ? `https://det607flagdetail.com/?invite=1&token_hash=${encodeURIComponent(tokenHash)}&type=${verificationType}`
      : String(invited.properties.action_link);
    const guidance = cadetType === "CADRE"
      ? "After onboarding, Cadre accounts can review published operations. Flag-detail self-signup is reserved for eligible GMC and POC cadets. Administrator access is managed by DET 607."
      : "After onboarding, you can view published schedules, select eligible flag-detail positions, check in for assigned details, and review your counseling records.";
    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!resendKey) return reply({ error: "The invitation was created, but the email sender is not configured" }, 500);
    const emailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        from: "DET 607 Flag Detail <noreply@mail.det607flagdetail.com>", to: [normalizedEmail],
        subject: "You are invited to DET 607 Flag Detail Management",
        html: `<h2>Welcome to DET 607 Flag Detail Management</h2><p>Hello ${escapeHtml(fullName)},</p><p>You have been invited to join the DET 607 flag-detail roster as <strong>${escapeHtml(cadetType)}</strong>.</p><p>Use the secure link below to create your password, then complete your profile with your phone number, class level, and school.</p><p><a href="${escapeHtml(setupLink)}">Create your account</a></p><p>${escapeHtml(guidance)}</p><p>If you were not expecting this invitation, you may disregard this email.</p>`,
      }),
    });
    if (!emailResponse.ok) return reply({ error: `The account was created, but the DET 607 email could not be sent: ${(await emailResponse.text()).slice(0, 300)}` }, 502);
    return reply({ ok: true });
  } catch (error) {
    console.error("Invitation failed", error);
    return reply({ error: "The invitation could not be completed. Review the details and try again." }, 500);
  }
});
