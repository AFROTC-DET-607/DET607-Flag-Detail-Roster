import { createClient } from "npm:@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "https://det607flagdetail.com",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "no-store"
};
const reply = (status:string,email?:string) => Response.json({status,email},{headers});
Deno.serve(async request=>{
  if(request.method==="OPTIONS") return new Response("ok",{headers});
  if(request.method!=="POST" || Number(request.headers.get("content-length"))>4096) return reply("invalid");
  try {
    const {secret,password}=await request.json();
    if(typeof secret!=="string" || !/^[a-f0-9]{64}$/.test(secret)) return reply("invalid");
    const inspect=password===undefined;
    if(!inspect && (typeof password!=="string" || password.trim().length<12 ||
      new TextEncoder().encode(password).length>72)) return reply("password");
    const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const {data,error}=await client.rpc("det_setup_access",{secret,operation:inspect?"inspect":"claim"});
    if(error) return reply("retry");
    if(!data) return reply("invalid");
    if(inspect) return reply("ready",data.email);
    // Both account and address come exclusively from the locked invitation.
    const result=await client.auth.admin.updateUserById(data.id,{password,email_confirm:true});
    if(result.error){
      await client.rpc("det_setup_access",{secret,operation:"release"});
      return reply(result.error.code==="weak_password"?"password":"retry");
    }
    return reply("saved",data.email);
  } catch { return reply("retry"); }
});
