import 'server-only';
import {createServerClient} from '@supabase/ssr';
import type {SupabaseClient,User} from '@supabase/supabase-js';
import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {authCookieOptions,configuredSupabase,registrationAvailability} from './connection-env';

export const config=()=>configuredSupabase();
export const configured=()=>Boolean(config());
export {registrationAvailability} from './connection-env';
export const turnstileSiteKey=()=>process.env.PGT_TURNSTILE_SITE_KEY?.trim()||'';
export const publicRegistration=()=>registrationAvailability()==='public';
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
export function verifiedTotpFactors(user:User) {
  const factors=Array.isArray(user.factors)?user.factors:[];
  return factors.filter(factor=>factor?.status==='verified'&&factor.factor_type==='totp');
}
export async function hasWorkspaceAssurance(client:SupabaseClient,user:User,token?:string) {
  if(!user.email_confirmed_at||!verifiedTotpFactors(user).length) return false;
  // Read AAL from the validated token and factors from Auth, never from the SSR cookie's user snapshot.
  const {data,error}=await client.auth.getClaims(token);
  return !error&&data?.claims.sub===user.id&&data.claims.aal==='aal2';
}
export async function session() {
  const auth=await verifiedSession();
  if(!await hasWorkspaceAssurance(auth.client,auth.user)) redirect('/mfa');
  return auth;
}
