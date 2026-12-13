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

const wait = () => new Promise(resolve=>setTimeout(resolve,600));
Deno.serve(async request=>{
  if(request.method!=="POST") return new Response(null,{status:405});
  const {ticket}=await request.json().catch(()=>({})) || {};
  if(typeof ticket!=="string" || !/^[0-9a-f-]{36}$/.test(ticket)) return new Response(null,{status:403});
  const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const {data,error}=await client.rpc("claim_detail_reminders",{ticket});
  if(error || !data) return Response.json({error:error?.code||"denied"},{status:403});
  const key=Deno.env.get("RESEND_API_KEY");
  if(!key) return Response.json({error:"provider missing"},{status:503});
  const headers={Authorization:"Bearer "+key,"Content-Type":"application/json"};
  if(data.mode==="reconcile"){
    // Read-only provider check for reminders scheduled by the former browser workflow.
    const matches=new Set<string>();
    let after="";
    for(let page=0;page<10;page++){
      const res=await fetch("https://api.resend.com/emails?limit=100"+after,{headers,signal:AbortSignal.timeout(5000)});
      if(!res.ok) return Response.json({provider:res.status},{status:502});
      const items=await res.json();
      for(const item of items.data){
        if(!item.scheduled_at || ["canceled","cancelled","failed"].includes(item.last_event)) continue;
        for(const job of data.jobs){
          if(item.to.includes(job.email) && Date.parse(item.scheduled_at)===Date.parse(job.due)
            && item.subject===message(job).subject) matches.add(job.id);
        }
      }
      if(!items.has_more || matches.size===data.jobs.length) break;
      after="&after="+items.data.at(-1).id;
      await wait();
    }
    const result=await client.rpc("import_detail_reminders",{job_ids:[...matches]});
    return Response.json({checked:data.jobs.length,existing:result.data,error:result.error?.code});
  }
  if(data.mode!=="send") return Response.json({ready:true});
  let accepted=0;
  for(const job of data.jobs){
    if(job!==data.jobs[0]) await wait();
    let failure=null;
    try{
      const res=await fetch("https://api.resend.com/emails",{method:"POST",
        headers:{...headers,"Idempotency-Key":"det607-reminder-"+job.id},
        body:JSON.stringify(message(job)),signal:AbortSignal.timeout(5000)});
      if(!res.ok) failure="provider "+res.status;
    }catch{ failure="network error"; }
    const result=await client.rpc("finish_detail_reminder",{job:job.id,ticket,failure});
    if(!failure && !result.error) accepted++;
  }
  return Response.json({claimed:data.jobs.length,accepted});
});
