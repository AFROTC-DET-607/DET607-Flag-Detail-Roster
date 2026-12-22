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
    // Compatibility for cached clients. Database triggers own these messages.
    if (["ASSIGNMENT_CONFIRMATION","ADMIN_ASSIGNMENT","SCHEDULE_PUBLISHED","DETAIL_REMINDER"].includes(eventType))
      return json({ok:true,queued:true});
    if (scheduledAt) return json({error:"Scheduling is managed by the queue"},400);
    const service=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const counselingEmail = eventType === "COUNSELING_SIGNATURE_REQUEST" && entityType === "counseling_case";
    let subject=subjectInput, html=htmlInput;
    if (counselingEmail) {
      if (!isAdmin && !isPoc) return json({ error: "POC or administrator access is required" }, 403);
      const { data: caseRow, error: caseError } = await userClient.from("counseling_cases")
        .select("id,cadet_id,initiated_by,status").eq("id", entityId).maybeSingle();
      if (caseError) return json({error:"Counseling lookup failed"},503);
      if (!caseRow || caseRow.cadet_id !== recipientId || caseRow.status !== "AWAITING_CADET_SIGNATURE") {
        return json({ error: "This counseling notice is unavailable" }, 404);
      }
      if (!isAdmin && caseRow.initiated_by !== user.id) return json({ error: "Only the initiating POC may send this counseling notice" }, 403);
      // Never accept arbitrary POC-supplied markup or counseling facts.
      subject = "DET 607 Counseling Awaiting Your Signature";
      html = `<h2>Counseling awaiting your signature</h2><p>You have a counseling record that requires your attention and signature.</p><p>Please sign in to DET 607 Flag Detail Management to review and sign it.</p><p><a href="https://det607flagdetail.com/?counseling=${encodeURIComponent(String(entityId))}">Review and sign counseling</a></p><p>This email does not include counseling details to protect your privacy.</p>`;
    } else if (!isAdmin || !["DETAIL_BLOCKED","DETAIL_TIME_UPDATED","DETAIL_ATTENTION_UPDATED","ASSIGNMENT_UPDATED"].includes(eventType)) {
      return json({error:"Administrator access required"},403);
    }
    const {error}=await service.rpc("queue_det_mail",{person:recipientId,kind_in:eventType,category_in:entityType,entity_in:entityId,title:subject,body:html});
    return error ? json({error:"Unable to queue notification"},500) : json({ok:true,queued:true});
  } catch (error) {
    console.error("Notification failed", error);
    return json({ error: "Notification could not be sent. Check the request and try again." }, 500);
  }
});
