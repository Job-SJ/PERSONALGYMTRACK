import 'server-only';
import {createServerClient} from '@supabase/ssr';
import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {authCookieOptions,configuredSupabase} from './connection-env';

export const config=()=>configuredSupabase();
export const configured=()=>Boolean(config());
export function registrationMode() {
  const mode=process.env.PGT_REGISTRATION_MODE;
  if(mode==='public'||(!mode&&process.env.PGT_PUBLIC_REGISTRATION==='true')) return 'public';
  return mode==='disabled'?'disabled':'invite';
}
export const turnstileSiteKey=()=>process.env.PGT_TURNSTILE_SITE_KEY?.trim()||'';
export const publicRegistration=()=>configured()&&registrationMode()==='public'&&Boolean(turnstileSiteKey());
export async function db() {
  const connection=config();
  if (!connection) throw new Error('The Supabase connection configuration is invalid.');
  const jar=await cookies();
  return createServerClient(connection.url,connection.key,{
    cookieOptions:authCookieOptions(),
    cookies:{getAll:()=>jar.getAll(),setAll:values=>{try {for(const {name,value,options} of values) jar.set(name,value,options);} catch { /* Proxy handles refresh for Server Components. */ }}},
  });
}
export async function verifiedSession() {
  if (!configured()) redirect('/');
  const client=await db();
  const {data,error}=await client.auth.getUser();
  if (error || !data.user) redirect('/login');
  if (!data.user.email_confirmed_at) redirect('/verify');
  return {client,user:data.user};
}
export async function session() {
  const auth=await verifiedSession();
  const {data,error}=await auth.client.auth.mfa.getAuthenticatorAssuranceLevel();
  if(error||data.currentLevel!=='aal2'||!auth.user.factors?.some(factor=>factor.status==='verified'&&factor.factor_type==='totp')) redirect('/mfa');
  return auth;
}
