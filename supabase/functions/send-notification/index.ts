import { createClient } from "npm:@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "https://det607flagdetail.com",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });
const validId = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return json({ error: "POST required" }, 405);
  if (Number(request.headers.get("content-length") || 0) > 32_000) return json({ error: "Notification payload is too large" }, 413);

  try {
    const authorization = request.headers.get("Authorization");
    if (!authorization) return json({ error: "Sign in required" }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !anonKey) return json({ error: "Email service is not configured" }, 500);
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) return json({ error: "Invalid session" }, 401);

    const { data: caller, error: callerError } = await userClient.rpc("get_my_profile").maybeSingle();
    if (callerError) return json({ error: "Roster access could not be verified" }, 500);
    if (!caller?.active) return json({ error: "An active roster account is required" }, 403);

    let payload: Record<string, unknown>;
    try { payload = await request.json(); }
    catch { return json({ error: "A valid JSON notification is required" }, 400); }
    const { recipientId, eventType, entityType, entityId, scheduledAt } = payload;
    if (!validId(recipientId) || !validId(entityId) || typeof eventType !== "string" || typeof entityType !== "string") {
      return json({ error: "Invalid notification fields" }, 400);
    }
    const subjectInput = typeof payload.subject === "string" ? payload.subject.trim() : "";
    const htmlInput = typeof payload.html === "string" ? payload.html : "";
    if (subjectInput.length < 1 || subjectInput.length > 180 || htmlInput.length < 1 || htmlInput.length > 20_000) {
      return json({ error: "Email subject or content is invalid" }, 400);
    }
    const isAdmin = ["ADMIN", "SUPER_ADMIN"].includes(caller.admin_level || "");
    const isPoc = caller.cadet_type === "POC";
    const ownAssignmentEmail = recipientId === user.id && ["ASSIGNMENT_CONFIRMATION", "DETAIL_REMINDER"].includes(String(eventType));
    const counselingEmail = eventType === "COUNSELING_SIGNATURE_REQUEST" && entityType === "counseling_case";
    if (scheduledAt && eventType !== "DETAIL_REMINDER") return json({ error: "Only detail reminders may be scheduled" }, 400);

    let subject = subjectInput;
    let html = htmlInput;
    if (counselingEmail) {
      if (!isAdmin && !isPoc) return json({ error: "POC or administrator access is required" }, 403);
      const { data: caseRow, error: caseError } = await userClient.from("counseling_cases")
        .select("id,cadet_id,initiated_by,status").eq("id", entityId).maybeSingle();
      if (caseError || !caseRow || caseRow.cadet_id !== recipientId || caseRow.status !== "AWAITING_CADET_SIGNATURE") {
        return json({ error: "This counseling notice is unavailable" }, 404);
      }
      if (!isAdmin && caseRow.initiated_by !== user.id) return json({ error: "Only the initiating POC may send this counseling notice" }, 403);
      // Never accept arbitrary POC-supplied markup or counseling facts.
      subject = "DET 607 Counseling Awaiting Your Signature";
      html = `<h2>Counseling awaiting your signature</h2><p>You have a counseling record that requires your attention and signature.</p><p>Please sign in to DET 607 Flag Detail Management to review and sign it.</p><p><a href="https://det607flagdetail.com/?counseling=${encodeURIComponent(String(entityId))}">Review and sign counseling</a></p><p>This email does not include counseling details to protect your privacy.</p>`;
    } else if (ownAssignmentEmail) {
      if (entityType !== "DETAIL") return json({ error: "Assignment notifications must reference a detail" }, 400);
      const { data: assignment, error: assignmentError } = await userClient.from("assignments")
        .select("id").eq("detail_id", entityId).eq("cadet_id", user.id).is("removed_at", null).maybeSingle();
      if (assignmentError || !assignment) return json({ error: "You are not assigned to that detail" }, 403);
    } else if (!isAdmin) {
      return json({ error: "Administrator access is required to notify another roster member" }, 403);
    }

    const { data: recipient, error: recipientError } = await userClient.from("profiles")
      .select("email,active").eq("id", recipientId).maybeSingle();
    if (recipientError || !recipient?.active || !recipient.email) return json({ error: "Recipient unavailable" }, 404);

    let scheduledFor: string | null = null;
    if (scheduledAt) {
      const requestedTime = new Date(String(scheduledAt));
      const now = new Date();
      if (Number.isNaN(requestedTime.getTime()) || requestedTime <= now) return json({ error: "A reminder must be scheduled in the future" }, 400);
      if (requestedTime.getTime() - now.getTime() > 30 * 24 * 60 * 60 * 1000) return json({ error: "Reminders can be scheduled up to 30 days ahead" }, 400);
      scheduledFor = requestedTime.toISOString();
    }

    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!resendKey) return json({ error: "Email provider is not configured" }, 500);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ from: "DET 607 Flag Detail <noreply@mail.det607flagdetail.com>", to: [recipient.email], subject, html, ...(scheduledFor ? { scheduled_at: scheduledFor } : {}) }),
    });
    if (!response.ok) {
      const providerError = (await response.text()).slice(0, 300);
      console.error("Email provider rejected request", providerError);
      return json({ error: "Email provider rejected the notification" }, 502);
    }

    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}") as Record<string, string>;
    const serviceKey = Object.values(secretKeys).find(value => typeof value === "string") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (serviceKey) {
      const service = createClient(url, serviceKey);
      const now = new Date().toISOString();
      const { error: logError } = await service.from("notification_outbox").insert({
        recipient_id: recipientId, event_type: eventType, entity_type: entityType, entity_id: entityId,
        scheduled_for: scheduledFor || now, delivered_at: scheduledFor ? null : now,
      });
      if (logError) console.error("Email sent but notification log insert failed", logError.message);
    } else {
      console.error("Email sent but notification log service credential is not configured");
    }
    return json({ ok: true });
  } catch (error) {
    console.error("Notification failed", error);
    return json({ error: "Notification could not be sent. Check the request and try again." }, 500);
  }
});
