import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';

export const fixturePort=Number(process.env.PGT_FIXTURE_PORT??(Number(process.env.PGT_PRIVATE_E2E_PORT??3141)-1));
export const userOne='10000000-0000-4000-8000-000000000001';
export const userTwo='20000000-0000-4000-8000-000000000002';
export const budgetUser='70000000-0000-4000-8000-000000000007';
export const unverifiedUser='80000000-0000-4000-8000-000000000008';
export const unenrolledUser='90000000-0000-4000-8000-000000000009';
const devices=['desktop','mobile'];
const lifecycles=new Map(devices.map((device,index)=>[device,{
  id:'a0000000-0000-4000-8000-00000000001'+index,email:'lifecycle-'+device+'@example.invalid',verified:false,password:'synthetic-password',
}]));
const registrations=new Map([...lifecycles.values()].map(entry=>[entry.id,entry]));
for(const [index,device] of devices.entries()){
  const id='d0000000-0000-4000-8000-00000000000'+index;
  registrations.set(id,{id,email:'qr-'+device+'@example.invalid',verified:true,password:'synthetic-password'});
}
const pendingInvitations=new Map(devices.map((device,index)=>[
  'synthetic-invite-'+device,{id:'b0000000-0000-4000-8000-00000000000'+index,email:'invite-'+device+'@example.invalid',verified:false},
]));
for(const entry of pendingInvitations.values()) registrations.set(entry.id,entry);
const stateFor=id=>registrations.get(id);
const factorId='30000000-0000-4000-8000-000000000003';
const secret='synthetic fixture signing material';
const format=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'});
const today=format.format(new Date());
const on=(offset)=>new Date(Date.parse(today)+offset*86400000).toISOString().slice(0,10);
const created='2025-01-01T00:00:00Z';
const template={id:'fixture-bench',title:'Bench Press (Barbell)',type:'weight_reps',equipment:'barbell',primary_muscle:'chest',secondary_muscles:['triceps']};
const extraTemplates=[['Cable Row','back'],['Leg Press','quadriceps'],['Hamstring Curl','hamstrings'],
  ['Lateral Raise','shoulders'],['Cable Curl','biceps'],['Triceps Extension','triceps']].map(([title,primary_muscle],index)=>({
  id:'fixture-extra-'+index,title,type:'weight_reps',primary_muscle,secondary_muscles:[],
}));
const entries=[{id:'40000000-0000-4000-8000-000000000004',day:today,meal:'Lunch',created_at:today+'T12:00:00Z',
  portion:{amount:200,unit:'g',food:{name:'Synthetic oat bowl',source:'Custom label',preparation:'As sold',basis:'g',values:{kcal:180,protein:12,carbs:20,fat:5}}}}];
const factors=[{id:factorId,status:'verified',factor_type:'totp',friendly_name:'Synthetic factor',created_at:created,updated_at:created}];
const coachConversations=new Map();
const coachTurns=new Map();
const confirmedFoods=new Map();
const signupAttempts=new Map();
const preMfaWorkspaceReads=new Map();
const preferences=new Map();
const account=(id)=>({id,aud:'authenticated',role:'authenticated',email:stateFor(id)?.email??(id===userOne?'one@example.invalid':'two@example.invalid'),created_at:created,
  email_confirmed_at:id===unverifiedUser||stateFor(id)?.verified===false?null:created,
  app_metadata:{provider:'email'},user_metadata:{},factors:id===unenrolledUser||(stateFor(id)&&!stateFor(id).enrolled)?[]:factors});
const base=(value)=>Buffer.from(JSON.stringify(value)).toString('base64url');
export function accessToken(id,aal='aal2'){
  const header=base({typ:'JWT',alg:'HS256'});
  const claims=base({sub:id,role:'authenticated',aud:'authenticated',aal,session_id:id,exp:Math.floor(Date.now()/1000)+3600,
    iss:'http://127.0.0.1:'+fixturePort+'/auth/v1',amr:[{method:aal==='aal2'?'mfa/totp':'password',timestamp:Math.floor(Date.now()/1000)}]});
  return header+'.'+claims+'.'+createHmac('sha256',secret).update(header+'.'+claims).digest('base64url');
}
function verify(token){
  try{
    const [a,b,c]=token.split('.');
    if(createHmac('sha256',secret).update(a+'.'+b).digest('base64url')!==c) return null;
    return JSON.parse(Buffer.from(b,'base64url').toString('utf8'));
  }catch{return null;}
}
function signIn(id,aal){
  return {access_token:accessToken(id,aal),refresh_token:'synthetic-refresh-'+id,token_type:'bearer',expires_in:3600,user:account(id)};
}
function rows(table,id){
  const isOne=id===userOne;
  if(table==='preferences') return [preferences.get(id)??(id===userTwo?{theme:'light',preferred_name:'Sam',coach_use_name:true}:{theme:'dark'})];
  if(table==='exercise_templates') return isOne?[template]:[template,...extraTemplates];
  if(table==='sync_state') return [];
  if(table==='nutrition_entries') return [...(isOne?entries:[]),...[...confirmedFoods.values()].filter(row=>row.user_id===id)];
  if(table==='nutrition_library') return isOne?[
    {id:'fixture-oats',kind:'food',name:'Synthetic oat bowl',servings:1,portions:[entries[0].portion]},
  ]:[];
  if(table==='nutrition_days') return [];
  if(table==='body_measurements') return [{id:'fixture-weight',day:on(-1),kind:'weight',source:'manual',value:isOne?82:61}];
  if(table==='workouts') return Array.from({length:isOne?12:3},(_,index)=>({
    id:'fixture-workout-'+index,title:(isOne?'Cedar':'Maple')+' session '+(index+1),source:'hevy',
    started_at:on(-1-index*4)+'T17:00:00Z',ended_at:on(-1-index*4)+(id===userTwo&&index===0?'T18:16:00Z':'T18:00:00Z'),
    notes:index<2?(isOne?['Great session (@Synthetic_Partner7) & @synthetic.track2','@SYNTHETIC_PARTNER7 @synthetic_partner7'][index]:'@synthetic_isolated'):null,
    workout_exercises:(id===userTwo&&index===0?[template,...extraTemplates]:[template]).map((exercise,position)=>({
      position,template_id:exercise.id,title:exercise.title,notes:null,
      workout_sets:Array.from({length:id===userTwo&&index===0?3:1},(_,set)=>({
        position:set,type:'normal',reps:5+set,weight_kg:(position?20+position*5:90)-index*2-set*2,
        duration_seconds:null,distance_meters:null,rpe:8,
      })).reverse(),
    })).reverse(),
  }));
  return [];
}

if(process.env.PGT_FIXTURE_LISTEN==='1'){
  const setupKey='JBSWY3DPEHPK3PXP';
  const setupUri='otpauth://totp/PERSONALGYMTRACK:synthetic?secret='+setupKey+'&issuer=PERSONALGYMTRACK';
  const setupQr=readFileSync('e2e-private/synthetic-enrollment.svg','utf8');
  const server=createServer(async(request,response)=>{
    const url=new URL(request.url,'http://127.0.0.1:'+fixturePort);
    let incoming='';
    for await(const chunk of request) incoming+=chunk;
    let body={};
    try{if(incoming) body=JSON.parse(incoming);}catch{}
    const send=(status,value)=>{response.writeHead(status,{'Content-Type':'application/json','x-supabase-api-version':'2024-01-01'});response.end(JSON.stringify(value));};
    const auth=request.headers.authorization?.replace(/^Bearer /,'')??'';
    const claims=verify(auth);
    if(url.pathname==='/health') return send(200,{ok:true});
    if(url.pathname.startsWith('/auth-workspace-reads/')) return send(200,preMfaWorkspaceReads.get(url.pathname.split('/').at(-1))??0);
    if(url.pathname==='/auth/v1/signup'&&process.env.PGT_AUTH_PUBLIC_E2E==='1'){
      if(body.gotrue_meta_security?.captcha_token!=='synthetic-accepted-token'){
        return send(400,{code:'captcha_failed',msg:'Captcha rejected'});
      }
      const attempts=(signupAttempts.get(body.email)??0)+1;
      signupAttempts.set(body.email,attempts);
      if(attempts>1) return send(429,{code:'over_email_send_rate_limit',msg:'Email limit'});
      const id='c0000000-0000-4000-8000-'+String(signupAttempts.size).padStart(12,'0');
      registrations.set(id,{id,email:body.email,password:body.password,verified:false});
      return send(200,account(id));
    }
    if(url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='password'){
      const registration=[...registrations.values()].find(row=>row.email===body.email);
      const id=registration?.id??(body.email==='two@example.invalid'?userTwo:body.email==='unenrolled@example.invalid'?unenrolledUser:userOne);
      const state=stateFor(id);
      if(body.password!==(state?state.password:'synthetic-password')||
        (state&&(!state.verified||state.deleted))) return send(400,{message:'Invalid credentials'});
      return send(200,signIn(id,id===userOne?'aal2':'aal1'));
    }
    if(url.pathname==='/auth/v1/verify'){
      const registration=body.type==='invite'?pendingInvitations.get(body.token_hash):body.type==='email'?
        [...registrations.values()].find(row=>row.id.startsWith('c')&&body.token_hash==='synthetic-confirm-'+row.email.split('@')[0]):undefined;
      if(registration&&!registration.verified){
        registration.verified=true;
        return send(200,signIn(registration.id,'aal1'));
      }
      const lifecycle=typeof body.token_hash==='string'?lifecycles.get(body.token_hash.split('-').at(-1)):undefined;
      const address=lifecycle?.email.split('@')[0];
      if(lifecycle&&body.token_hash==='synthetic-confirm-'+address&&body.type==='email'&&!lifecycle.verified){
        lifecycle.verified=true;
        return send(200,signIn(lifecycle.id,'aal1'));
      }
      if(lifecycle?.verified&&!lifecycle.deleted&&body.token_hash==='synthetic-recovery-'+address&&body.type==='recovery') return send(200,signIn(lifecycle.id,'aal1'));
      return send(403,{code:'otp_expired',message:'Expired token'});
    }
    if(url.pathname==='/auth/v1/user'){
      const state=stateFor(claims?.sub);
      if(!claims||state?.deleted) return send(401,{message:'Invalid session'});
      if(state&&request.method==='PUT'){
        if(state.enrolled&&claims.aal!=='aal2') return send(401,{code:'insufficient_aal',message:'Authenticator required'});
        state.password=body.password;
      }
      return send(200,account(claims.sub));
    }
    if(url.pathname==='/auth/v1/factors'&&(claims?.sub===unenrolledUser||stateFor(claims?.sub))){
      const svg=claims.sub===unenrolledUser?'invalid synthetic SVG':
        stateFor(claims.sub).email==='qr-mobile@example.invalid'?encodeURIComponent(setupQr):setupQr;
      return send(200,{id:factorId,type:'totp',totp:{secret:setupKey,uri:setupUri,qr_code:svg+' \r\n\t'}});
    }
    if(url.pathname.endsWith('/challenge')&&(claims?.sub===userTwo||stateFor(claims?.sub))) return send(200,{id:'synthetic-challenge',expires_at:Math.floor(Date.now()/1000)+300});
    if(url.pathname.endsWith('/verify')&&(claims?.sub===userTwo||stateFor(claims?.sub))){
      if(body.code!=='123456') return send(400,{message:'Invalid code'});
      const state=stateFor(claims.sub);
      if(state) state.enrolled=true;
      return send(200,signIn(claims.sub,'aal2'));
    }
    if(url.pathname==='/auth/v1/logout'&&claims) return send(200,{});
    if(url.pathname.startsWith('/rest/v1/')){
      const table=url.pathname.split('/')[3];
      const filters=url.searchParams;
      const owner=filters.get('user_id')?.slice(3)??body.user_id;
      const objectResponse=request.headers.accept?.includes('vnd.pgrst.object');
      const recordId=filters.get('id')?.slice(3);
      if(claims?.aal==='aal1'&&request.method==='GET'){
        preMfaWorkspaceReads.set(claims.sub,(preMfaWorkspaceReads.get(claims.sub)??0)+1);
      }
      if(auth==='sb_secret_synthetic-fixture'){
        if(url.pathname.endsWith('/reserve_auth_request')) return send(200,true);
        if(table==='rpc'&&url.pathname.endsWith('/reserve_coach_turn')){
          return send(200,body.cost_micros===0?{id:'50000000-0000-4000-8000-000000000005'}:{reason:'monthly_budget'});
        }
        if(table==='coach_settings'&&(owner===userOne||owner===userTwo||owner===budgetUser)) return send(200,[{
          enabled:true,consent_at:created,chat_consent_at:created,credential_source:'instance',
          model:owner===userOne?'synthetic/free':owner===budgetUser?'synthetic/paid':'synthetic/fallback',
          endpoint:'synthetic',prompt_price:owner===budgetUser?0.000002:0,completion_price:0,monthly_micros:0,revision:'60000000-0000-4000-8000-000000000006',
        }]);
        if(table==='coach_conversations'||table==='coach_turns'){
          const records=table==='coach_conversations'?coachConversations:coachTurns;
          if(request.method==='POST'){
            const record={title:'New chat',updated_at:created,created_at:new Date(Date.parse(created)+records.size).toISOString(),answer:null,...body};
            records.set(record.id,record);
            return send(201,objectResponse?record:[record]);
          }
          let selected=[...records.values()].filter(row=>row.user_id===owner&&(!recordId||row.id===recordId));
          const conversation=filters.get('conversation_id')?.slice(3);
          if(conversation) selected=selected.filter(row=>row.conversation_id===conversation);
          const attempt=filters.get('attempt')?.match(/^eq\.(.*)$/)?.[1];
          if(attempt) selected=selected.filter(row=>row.attempt===attempt);
          if(request.method==='PATCH'&&!filters.get('started_at')?.startsWith('lt.')) for(const row of selected) Object.assign(row,body);
          if(filters.get('order')?.startsWith('created_at.desc')) selected.sort((a,b)=>b.created_at.localeCompare(a.created_at));
          return send(200,objectResponse?selected[0]??null:selected);
        }
        return send(200,[]);
      }
      if(!claims||claims.aal!=='aal2'||[unverifiedUser,unenrolledUser].includes(claims.sub)) return send(403,{code:'42501',message:'Access denied'});
      if(table==='rpc'&&url.pathname.endsWith('/delete_my_account')&&stateFor(claims.sub)?.email.startsWith('lifecycle-')){
        stateFor(claims.sub).deleted=true;
        return send(200,true);
      }
      if(table==='body_measurements'&&filters.get('day')==='gte.2020-01-02') return send(503,{message:'Synthetic tool failure'});
      if(table==='nutrition_entries'&&request.method==='POST'&&filters.get('on_conflict')==='user_id,id'&&
        request.headers.prefer?.includes('resolution=ignore-duplicates')){
        if(!Array.isArray(body)||body.some(row=>row.user_id!==claims.sub)) return send(403,{code:'42501',message:'Access denied'});
        for(const row of body){
          const key=row.user_id+':'+row.id;
          if(!confirmedFoods.has(key)) confirmedFoods.set(key,{...row,created_at:created});
        }
        return send(201,[]);
      }
      if(table==='preferences'&&request.method==='POST'){
        if(body.user_id!==claims.sub) return send(403,{code:'42501',message:'Access denied'});
        preferences.set(claims.sub,{...rows(table,claims.sub)[0],...body});
        return send(201,[]);
      }
      if(table==='coach_conversations'){
        return send(200,[...coachConversations.values()].filter(row=>row.user_id===claims.sub&&(!recordId||row.id===recordId)));
      }
      if(table==='coach_turns'){
        const conversation=filters.get('conversation_id')?.slice(3);
        return send(200,[...coachTurns.values()].filter(row=>row.user_id===claims.sub&&row.conversation_id===conversation));
      }
      if(table==='workouts'&&filters.get('select')==='id,started_at,ended_at,notes'){
        const records=rows(table,claims.sub);
        if(claims.sub===userOne){
          const older=Array.from({length:505},(_,index)=>({...records.at(-1),id:'older-'+index,
            started_at:on(-100-index)+'T17:00:00Z',ended_at:on(-100-index)+'T18:00:00Z',
            notes:index===504?'@synthetic_partner7':null}));
          records.push(...older);
        }
        const offset=Number(filters.get('offset')??0);
        const selected=records.slice(offset,offset+Number(filters.get('limit')??200));
        response.setHeader('Content-Range',`${offset}-${offset+selected.length-1}/${records.length}`);
        return send(200,selected);
      }
      const records=rows(table,claims.sub);
      const inRange=(row,key)=>filters.getAll(key).every(filter=>{
        const [operator,...rest]=filter.split('.');
        const value=rest.join('.');
        return operator==='gte'?row[key]>=value:operator==='lte'?row[key]<=value:operator==='lt'?row[key]<value:true;
      });
      const filtered=records.filter(row=>inRange(row,'started_at')&&inRange(row,'day'));
      return send(200,filtered.slice(0,Number(filters.get('limit')??filtered.length)));
    }
    return send(404,{message:'Synthetic endpoint unavailable'});
  });
  server.listen(fixturePort,'127.0.0.1');
}
