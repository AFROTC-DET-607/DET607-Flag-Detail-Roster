import { createClient } from "npm:@supabase/supabase-js@2";

function message(job: Record<string,any>) {
  const date = new Date(job.detail_date+"T12:00Z").toLocaleDateString("en-US",{
    weekday:"long",month:"long",day:"numeric",year:"numeric",timeZone:"UTC"
  });
  const kind = job.detail_type==="REVEILLE" ? "Reveille" : "Retreat";
  const label = job.hours_before===24 ? "24-hour" : "One-hour";
  const clock = (value:string) => value.slice(0,5).replace(":","");
  return {
    from:"DET 607 Flag Detail <noreply@mail.det607flagdetail.com>",to:[job.email],
    subject:label+" reminder: DET 607 Flag Detail — "+kind+", "+date,
    html:"<h2>Flag detail reminder</h2><p>Your "+kind+" flag detail is on <strong>"+date+
      "</strong>.</p><p>Report at <strong>"+clock(job.report_time)+"</strong> Eastern. Ceremony at "+
      clock(job.ceremony_time)+" Eastern.</p><p>Report to the Detachment Lounge. Check the <a href='https://det607flagdetail.com/'>DET 607 schedule</a> for instructions.</p>"
  };
}

function quota(response:Response,name:string) {
  const value=response.headers?.get("x-resend-"+name+"-quota");
  return value && /^\d+$/.test(value) ? Number(value) : null;
}

const wait = () => new Promise(resolve=>setTimeout(resolve,600));
Deno.serve(async request=>{
  if(request.method!=="POST") return new Response(null,{status:405});
  const {ticket}=await request.json().catch(()=>({})) || {};
  if(typeof ticket!=="string" || !/^[0-9a-f-]{36}$/.test(ticket)) return new Response(null,{status:403});
  const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const key=Deno.env.get("RESEND_API_KEY");
  if(!key) return Response.json({error:"provider missing"},{status:503});
  const {data,error}=await client.rpc("claim_detail_reminders",{ticket});
  if(error || !data) return Response.json({error:"denied"},{status:403});
  if(data.mode!=="send") return Response.json({ready:true});
  let accepted=0;
  for(const job of data.jobs){
    if(job!==data.jobs[0]) await wait();
    let failure:string|null=null, daily:number|null=null, monthly:number|null=null;
    const auth=job.kind==="INVITE" || job.kind==="PASSWORD_RESET";
    try{
      const payload=job.kind==="DETAIL_REMINDER" ? message(job) : {
        from:"DET 607 Flag Detail <noreply@mail.det607flagdetail.com>",to:[job.email],subject:job.subject,html:job.html
      };
      if(job.kind==="INVITE"){
        const {data:secret,error}=await client.rpc("det_issue_setup",{job_id:job.id,job_lease:ticket});
        if(error || !secret) throw Error("invite unavailable");
        if(secret==="resume"){
          payload.subject="Finish your DET 607 profile";
          payload.html='<h2>DET 607 Flag Detail Management</h2><p>Your password is already set. <a href="https://det607flagdetail.com/">Sign in</a> to finish your profile. If you cannot sign in, contact the Super Admin for setup assistance.</p>';
        } else {
          payload.html=payload.html.replace('href="DET607_SECURE_LINK"','href="https://det607flagdetail.com/#setup='+secret+'"')
            +'<p>Valid for seven days from sending. You can reopen this link until you save your password. Use the newest invitation. After saving, sign in to finish your profile.</p>';
        }
      } else if(auth){
        // No login tokens are stored in the queue, logs, or usage dashboard.
        const gate=await client.rpc("det_reset_allowed",{member_id:job.member,address:job.email});
        if(gate.error || gate.data!==true) throw Error("recipient unavailable");
        const mode="recovery";
        const options={redirectTo:"https://det607flagdetail.com/?"+mode+"=1"};
        const {data:link,error}=await client.auth.admin.generateLink({type:"recovery",email:job.email,options});
        if(error || !link.properties?.hashed_token || link.user?.id!==job.member) throw Error("link failed");
        const url="https://det607flagdetail.com/?"+mode+"=1&amp;type=recovery&amp;token_hash="+encodeURIComponent(link.properties.hashed_token);
        payload.html=payload.html.replace('href="DET607_SECURE_LINK"','href="'+url+'"');
      }
      const res=await fetch("https://api.resend.com/emails",{method:"POST",
        headers:{Authorization:"Bearer "+key,"Content-Type":"application/json",
          "Idempotency-Key":"det607-reminder-"+job.id+(auth?"-"+ticket:"")},
        body:JSON.stringify(payload),signal:AbortSignal.timeout(5000)});
      daily=quota(res,"daily"); monthly=quota(res,"monthly");
      if(!res.ok) {
        failure="provider "+res.status;
        if(res.status===429){
          const reason=await res.json().catch(()=>({}));
          if(["daily_quota_exceeded","monthly_quota_exceeded"].includes(reason.name)) failure=reason.name;
        }
      }
    }catch(e){failure=e instanceof Error && e.message==="link failed"?"link failed":"network error";}
    const result=await client.rpc("complete_det_mail",{job:job.id,ticket,failure,daily,monthly});
    if(!failure && !result.error) accepted++;
    if(result.error || (daily!==null && daily>=95) || (monthly!==null && monthly>=3000) || failure?.endsWith("quota_exceeded")) break;
  }
  return Response.json({claimed:data.jobs.length,accepted});
});
