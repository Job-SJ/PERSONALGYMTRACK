'use server';
import {cookies} from 'next/headers';
import {localeCookie,resolveLocale,themeCookie} from '../lib/format';
import {redirect} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {configured,config,db,hasWorkspaceAssurance,publicRegistration,registrationAvailability,session,turnstileSiteKey,verifiedSession,verifiedTotpFactors} from '../lib/supabase';
import {hevy,HevyError} from '../lib/hevy';
import {runSync} from '../lib/sync';
import {connectHevy} from '../lib/hevy-connection';
import {parseCsv} from '../lib/csv';
import {authenticatorName} from '../lib/authenticator-name';
import {normalizeMfaQr} from '../lib/mfa-qr';
import {reserveAuthRequest} from '../lib/auth-budget';
import {integrationCredentials} from '../lib/integration-credentials';

const back=(section:string,status:string):never=>redirect('/app/'+section+'?status='+encodeURIComponent(status));
const recoveryCookie='pgt-password-recovery';
const emailAddress=z.email().max(254);
const newPassword=z.string().min(12).max(72).refine(value=>new TextEncoder().encode(value).length<=72);
const captcha=(form:FormData)=>{
  const value=form.get('cf-turnstile-response');
  return typeof value==='string'&&value.length<=2048&&value ? value : undefined;
};
const captchaMissing=(form:FormData)=>Boolean(turnstileSiteKey())&&!captcha(form);

export async function login(form:FormData) {
  if(!configured()) redirect('/?status=setup');
  if(captchaMissing(form)) redirect('/login?status=captcha');
  const input=z.object({email:emailAddress,password:z.string().min(1).max(1024)}).safeParse(Object.fromEntries(form));
  if(!input.success||!await reserveAuthRequest('login')) redirect('/login?status=failed');
  const client=await db();
  const {data,error}=await client.auth.signInWithPassword({...input.data,options:{captchaToken:captcha(form)}});
  if(error||!data.user) redirect('/login?status='+ (error?.code==='captcha_failed'?'captcha':'failed'));
  if(!data.user.email_confirmed_at) redirect('/verify');
  redirect(await hasWorkspaceAssurance(client,data.user)?'/app':'/mfa');
}
async function clearAuthCookies(){
  const connection=config();
  if(!connection) return;
  const jar=await cookies();
  jar.delete(recoveryCookie);
  const key='sb-'+new URL(connection.url).hostname.split('.')[0]+'-auth-token';
  for(const {name} of jar.getAll()) if(name===key||name.startsWith(key+'.')||name.startsWith(key+'-')) jar.delete(name);
}
export async function logout(){
  if(configured()){
    try{await (await db()).auth.signOut({scope:'local'});}
    catch{/* Local cookies are cleared even if Auth is unreachable. */}
    finally{await clearAuthCookies();}
  }
  redirect('/');
}
export async function register(form:FormData){
  if(!publicRegistration()) redirect('/register');
  if(captchaMissing(form)) redirect('/register?status=captcha');
  const input=z.object({email:emailAddress,password:newPassword}).safeParse(Object.fromEntries(form));
  if(!input.success) redirect('/register?status=invalid');
  if(!await reserveAuthRequest('register')) redirect('/verify?sent=signup');
  const client=await db();
  const {data,error}=await client.auth.signUp({...input.data,options:{captchaToken:captcha(form)}});
  if(data.session){
    try{await client.auth.signOut({scope:'local'});}
    finally{await clearAuthCookies();}
    redirect('/register?status=unavailable');
  }
  if(error?.code==='captcha_failed') redirect('/register?status=captcha');
  if(error?.code==='signup_disabled') redirect('/register?status=unavailable');
  redirect('/verify?sent=signup');
}
export async function sendReset(form:FormData) {
  if(captchaMissing(form)) redirect('/reset?status=captcha');
  const email=emailAddress.safeParse(form.get('email'));
  if(configured()&&email.success&&await reserveAuthRequest('reset')){
    const {error}=await (await db()).auth.resetPasswordForEmail(email.data,{captchaToken:captcha(form)});
    if(error?.code==='captcha_failed') redirect('/reset?status=captcha');
  }
  redirect('/reset?sent=1');
}
export async function resendVerification(form:FormData) {
  if(captchaMissing(form)) redirect('/verify?status=captcha');
  const email=emailAddress.safeParse(form.get('email'));
  if(configured()&&email.success&&await reserveAuthRequest('resend')){
    const {error}=await (await db()).auth.resend({type:'signup',email:email.data,options:{captchaToken:captcha(form)}});
    if(error?.code==='captcha_failed') redirect('/verify?status=captcha');
  }
  redirect('/verify?sent=1');
}
export async function confirmEmailLink(form:FormData) {
  const invite=form.get('type')==='invite';
  if(invite&&registrationAvailability()==='disabled') redirect('/register');
  const invalidInvite='/auth/confirm?type=invite';
  const expired=form.get('type')==='recovery'?'/reset?status=expired':invite?invalidInvite:'/verify?status=expired';
  const input=z.object({
    token_hash:z.string().regex(/^[A-Za-z0-9_-]{20,256}$/),
    type:z.enum(['signup','email','invite','recovery']),
  }).safeParse(Object.fromEntries(form));
  if(!configured()||!input.success) redirect(expired);
  const {type,token_hash}=input.data;
  const password=type==='invite'?newPassword.safeParse(form.get('password')):null;
  if(password&&!password.success) redirect(invalidInvite+'&status=password&token_hash='+token_hash);
  const client=await db();
  const {error}=await client.auth.verifyOtp({type,token_hash});
  if(error) redirect(expired);
  if(type==='recovery'){
    const {data}=await client.auth.getClaims();
    if(typeof data?.claims.session_id!=='string') redirect('/reset?status=failed');
    (await cookies()).set(recoveryCookie,data.claims.session_id,{
      path:'/',httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',maxAge:600,
    });
    redirect('/auth/new-password');
  }
  if(password?.success){
    const result=await client.auth.updateUser({password:password.data});
    if(result.error){
      try{await client.auth.signOut({scope:'local'});}
      finally{await clearAuthCookies();}
      redirect('/reset?status=invite-password');
    }
  }
  redirect('/mfa');
}
export async function finishPasswordRecovery(form:FormData){
  const {client,user}=await verifiedSession();
  const {data}=await client.auth.getClaims();
  const marker=(await cookies()).get(recoveryCookie)?.value;
  if(!marker||marker!==data?.claims.session_id) redirect('/reset?status=expired');
  const password=newPassword.safeParse(form.get('password'));
  if(!password.success) redirect('/auth/new-password?status=invalid');
  const factors=user.factors?.filter(item=>item.status==='verified'&&item.factor_type==='totp')??[];
  if(factors.length){
    const code=z.string().regex(/^\d{6}$/).safeParse(form.get('code'));
    const factor=factors.find(item=>item.id===form.get('factor'))??factors[0];
    if(!code.success||!await reserveAuthRequest('mfa',user.id)) redirect('/auth/new-password?status=failed');
    const challenge=await client.auth.mfa.challengeAndVerify({factorId:factor.id,code:code.data});
    if(challenge.error) redirect('/auth/new-password?status=failed');
  }
  const result=await client.auth.updateUser({password:password.data});
  if(result.error) redirect('/auth/new-password?status=failed');
  try{await client.auth.signOut({scope:'global'});}
  catch{/* Password changes revoke other sessions in Supabase Auth. */}
  finally{await clearAuthCookies();}
  redirect('/login?status=reset');
}
type Enrollment={id?:string;secret?:string;qr?:string;error?:string};
export async function enrollMfa():Promise<Enrollment> {
  const {client,user}=await verifiedSession();
  const verified=verifiedTotpFactors(user);
  if(verified.length) return {error:'Authenticator setup is unavailable.'};
  const factors=Array.isArray(user.factors)?user.factors:[];
  for(const factor of factors.filter(f=>f?.factor_type==='totp'&&f.status==='unverified')){
    const removed=await client.auth.mfa.unenroll({factorId:factor.id});
    if(removed.error) return {error:'setup'};
  }
  try{
    const result=await client.auth.mfa.enroll({factorType:'totp',issuer:'PERSONALGYMTRACK',friendlyName:authenticatorName(verified)});
    if(result.error) return {error:'setup'};
    return {id:result.data.id,secret:result.data.totp.secret,qr:normalizeMfaQr(result.data.totp.qr_code)};
  }catch{
    return {error:'setup'};
  }
}
export async function confirmMfa(_previous:Enrollment|null,form:FormData):Promise<Enrollment> {
  const {client,user}=await verifiedSession();
  const input=z.object({factor:z.uuid(),code:z.string().regex(/^\d{6}$/)}).safeParse(Object.fromEntries(form));
  if(!input.success||!await reserveAuthRequest('mfa',user.id)) return {error:'code'};
  const result=await client.auth.mfa.challengeAndVerify({factorId:input.data.factor,code:input.data.code});
  if(result.error) return {error:'code'};
  redirect('/app');
}
export async function verifyMfa(form:FormData) {
  const code=z.string().regex(/^\d{6}$/).safeParse(form.get('code'));
  if(!code.success) redirect('/mfa?status=failed');
  const {client,user}=await verifiedSession();
  if(!await reserveAuthRequest('mfa',user.id)) redirect('/mfa?status=failed');
  const factors=verifiedTotpFactors(user);
  const factor=factors.find(item=>item.id===form.get('factor'))??factors[0];
  if(!factor) redirect('/mfa?status=failed');
  const result=await client.auth.mfa.challengeAndVerify({factorId:factor.id,code:code.data});
  if(result.error) redirect('/mfa?status=failed');
  redirect('/app');
}
export async function deleteAccount(form:FormData) {
  const {client,user}=await session();
  const code=z.string().regex(/^\d{6}$/).safeParse(form.get('code'));
  const {data}=await client.auth.mfa.listFactors();
  const factor=data?.totp.find(item=>item.id===form.get('factor'))??data?.totp[0];
  if(!code.success||!factor||form.get('confirm')!=='yes'||!await reserveAuthRequest('mfa',user.id)) return back('account','failed');
  const check=await client.auth.mfa.challengeAndVerify({factorId:factor.id,code:code.data});
  if(check.error) back('account','failed');
  const result=await client.rpc('delete_my_account');
  if(result.error||result.data!==true) back('account','failed');
  await logout();
}
export async function savePreferredName(form:FormData) {
  const {client,user}=await session();
  const parsed=z.string().trim().max(50).safeParse(form.get('name'));
  if(!parsed.success) return back('account','failed');
  const {error}=await client.from('preferences').upsert({user_id:user.id,preferred_name:parsed.data||null,coach_use_name:Boolean(parsed.data)&&form.get('coach')==='yes'});
  return back('account',error?'failed':'saved');
}
export async function setPassword(form:FormData) {
  const {client}=await session();
  const password=newPassword.safeParse(form.get('password'));
  if (!password.success) back('settings','Use a password of 12 to 72 characters.');
  const result=await client.auth.updateUser({password:password.data});
  back('settings',result.error?'Password could not be updated.':'Password updated.');
}
export async function sync(form:FormData) {
  const authenticated=await session();
  const credentials=integrationCredentials(authenticated,'hevy');
  let status='Synchronization complete.';
  try {
    const key=await credentials.read();
    if(!key) throw new HevyError('Connect Hevy before synchronizing.');
    if (form.get('mode')==='test') {
      if(process.env.SUPABASE_SERVER_SECRET && !await credentials.reserveCheck()) throw new HevyError('Wait 15 seconds before testing again.');
      await hevy(key).test(AbortSignal.timeout(12000));
      status='Hevy connection verified.';
    } else {
      await runSync(authenticated.client,authenticated.user.id,key,form.get('mode')==='backfill');
      revalidatePath('/app');
    }
  } catch(err) {
    status=err instanceof HevyError?err.message:'Synchronization failed.';
  }
  revalidatePath('/app','layout');
  back('integrations',status);
}
export async function configureHevy(form:FormData) {
  const owner=await session();
  const credentials=integrationCredentials(owner,'hevy');
  const mode=z.enum(['connect','disconnect','migrate']).safeParse(form.get('mode'));
  if(!mode.success) return back('integrations','Choose a valid connection action.');
  let status:string;
  try {
    if(mode.data==='disconnect'){
      await credentials.disconnect();
      status='Hevy disconnected. Imported workouts are still available.';
    }else{
      const initial=mode.data==='connect'&&!await credentials.connected();
      const key=await connectHevy(owner,mode.data==='migrate'?await credentials.read():form.get('key'));
      status='Hevy connection verified and saved.';
      if(initial){
        try{await runSync(owner.client,owner.user.id,key);status='Hevy connected and workouts synced.';}
        catch{status='Hevy connected. Use Sync workouts to retry the initial import.';}
        revalidatePath('/app');
      }
    }
  }catch(error){
    status=error instanceof HevyError ? error.message : 'Hevy settings could not be saved. Check instance configuration and try again.';
  }
  revalidatePath('/app/integrations');
  back('integrations',status);
}
export async function importCsv(form:FormData) {
  const {client}=await session();
  const file=form.get('csv');
  if (!(file instanceof File) || file.size===0 || file.size>1500000) back('integrations','Choose a Hevy CSV under 1.5 MB.');
  let status:string;
  try {
    const items=parseCsv(await (file as File).text());
    const result=await client.rpc('store_workouts',{items});
    status=result.error?'Import could not be stored.':`${items.length} workouts processed.`;
  } catch {status='CSV could not be read. Check the format and timestamps.';}
  revalidatePath('/app','layout');
  back('integrations',status);
}
const date=z.iso.date();
export async function measurement(form:FormData) {
  const {client,user}=await session();
  const id=z.uuid().safeParse(form.get('id'));
  if (form.get('mode')==='delete' && id.success) {
    const {error}=await client.from('body_measurements').delete().eq('id',id.data).eq('source','manual');
    back('body',error?'Measurement could not be deleted.':'Measurement deleted.');
  }
  const data=z.object({day:date,kind:z.enum(['weight','body_fat','muscle_mass','waist','arm','chest','thigh','calf']),value:z.coerce.number().positive().max(700)}).safeParse(Object.fromEntries(form));
  if (!data.success) return back('body','Enter a valid measurement.');
  if (data.data.kind==='body_fat' && data.data.value>100) return back('body','Enter a percentage between 0 and 100.');
  const row={...data.data,user_id:user.id,source:'manual'};
  const table=client.from('body_measurements');
  const result=id.success?await table.update(row).eq('id',id.data).eq('source','manual'):await table.insert(row);
  back('body',result.error?'Measurement could not be saved. Check for an existing entry on that date.':'Measurement saved.');
}
export async function goal(form:FormData) {
  const {client,user}=await session();
  const id=z.uuid().safeParse(form.get('id'));
  const status=z.enum(['active','paused','archived']).safeParse(form.get('status'));
  if (id.success && status.success) {
    const result=await client.from('goals').update({status:status.data}).eq('id',id.data);
    return back('goals',result.error?'Goal could not be updated.':'Goal updated.');
  }
  const data=z.object({title:z.string().trim().min(1).max(100),kind:z.enum(['workouts','weekly_workouts','weight']),target:z.coerce.number().positive().max(100000),deadline:date.or(z.literal(''))}).safeParse(Object.fromEntries(form));
  if (!data.success) return back('goals','Enter a valid target and title.');
  const result=await client.from('goals').insert({...data.data,user_id:user.id,deadline:data.data.deadline||null});
  back('goals',result.error?'Goal could not be saved.':'Goal saved.');
}
export async function preferences(form:FormData) {
  const {client,user}=await session();
  const theme=z.enum(['dark','light','oled']).safeParse(form.get('theme'));
  if (!theme.success) return back('settings','Select a theme.');
  const result=await client.from('preferences').upsert({user_id:user.id,theme:theme.data});
  if (!result.error) {
    const jar=await cookies();
    const options={path:'/',httpOnly:true,sameSite:'lax' as const,maxAge:31536000};
    jar.set(localeCookie,resolveLocale(String(form.get('locale'))),options);
    jar.set(themeCookie,theme.data,options);
  }
  back('settings',result.error?'Preferences could not be saved.':'Preferences saved.');
}
