import {createClient} from "npm:@supabase/supabase-js@2";

const headers={
 "Access-Control-Allow-Origin":"https://det607flagdetail.com",
 "Access-Control-Allow-Methods":"POST, OPTIONS",
 "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
 "Cache-Control":"no-store"
};
const reply=(status:string,code?:string)=>Response.json({status,code},{headers});
const bytes=new TextEncoder();
async function digest(code:string){
 const key=await crypto.subtle.importKey("raw",bytes.encode(Deno.env.get("RECOVERY_CODE_KEY")!),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const signed=await crypto.subtle.sign("HMAC",key,bytes.encode("det607/recovery/v1/"+code));
 return Array.from(new Uint8Array(signed),v=>v.toString(16).padStart(2,"0")).join("");
}
function generate(){
 let code="";
 while(code.length<10){
  for(const value of crypto.getRandomValues(new Uint8Array(16))){
   if(value<250)code+=String(value%10);
   if(code.length===10)break;
  }
 }
 return code;
}
// Called only after Auth has verified the token or issued the fresh password session.
function sessionId(token:string){
 const body=token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");
 return JSON.parse(atob(body)).session_id;
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST"||Number(req.headers.get("content-length"))>4096)return reply("invalid");
 try{
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!;
  if(!Deno.env.get("RECOVERY_CODE_KEY"))return reply("unavailable");
  const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
  const service=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,opts);
  const {action,email,code,password,person,verified}=await req.json();
  if(typeof password!=="string"||password.length>512)return reply("invalid");
  if(action==="issue"){
   const authorization=req.headers.get("authorization")||"";
   if(!authorization.startsWith("Bearer ")||verified!==true||typeof person!=="string")return reply("denied");
   const caller=createClient(url,anon,{...opts,global:{headers:{Authorization:authorization}}});
   const {data:{user},error}=await caller.auth.getUser();
   if(error||!user?.email||user.id===person)return reply("denied");
   const {data:profile}=await caller.rpc("get_my_profile").maybeSingle();
   if(!profile?.active||profile.admin_level!=="SUPER_ADMIN")return reply("denied");
   const proof=createClient(url,anon,opts);
   const {data,error:loginError}=await proof.auth.signInWithPassword({email:user.email,password});
   if(loginError||!data.session)return reply("reauth");
   try{
    if(data.user?.id!==user.id)return reply("denied");
    const fresh=generate();
    const result=await service.rpc("det_issue_code",{actor:user.id,person,verified,
      login_id:sessionId(authorization.slice(7)),proof_id:sessionId(data.session.access_token),code_digest:await digest(fresh)});
    if(result.error)return reply("unavailable");
    return result.data===true?reply("issued",fresh):reply("denied");
   }finally{await proof.auth.signOut({scope:"local"});}
  }
  if(action!=="redeem"||typeof email!=="string"||email.length>254||typeof code!=="string"||!/^\d{10}$/.test(code))return reply("invalid");
  if(password.trim().length<12||bytes.encode(password).length>72)return reply("password");
  const {data:id,error}=await service.rpc("det_claim_code",{address:email.trim().toLowerCase(),code_digest:await digest(code)});
  if(error)return reply("unavailable");
  if(!id)return reply("invalid");
  // The locked claim supplies the target. A failed Auth update never makes a code reusable.
  const result=await service.auth.admin.updateUserById(id,{password});
  return reply(result.error?"consumed":"saved");
 }catch{return reply("unavailable");}
});
