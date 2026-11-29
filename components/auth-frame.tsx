import {cookies,headers} from 'next/headers';
import Image from 'next/image';
import Link from 'next/link';
import {authCopy} from '../lib/auth-copy';
import {localeCookie,themeCookie} from '../lib/format';
import {turnstileSiteKey} from '../lib/supabase';
import {Turnstile} from './turnstile';
import {AuthPassword} from './auth-controls';

export async function authLocale(){
  const language=(await cookies()).get(localeCookie)?.value??(await headers()).get('accept-language')?.split(',')[0];
  return Boolean(language?.toLowerCase().startsWith('nl'));
}

export async function AuthFrame({title,children,theme}:{title:string;children:React.ReactNode;theme?:string}){
  const [nl,jar]=await Promise.all([authLocale(),cookies()]);
  const saved=theme??jar.get(themeCookie)?.value;
  return <main className={'auth auth-flow theme-'+(saved==='light'||saved==='oled'?saved:'dark')} lang={nl?'nl':'en'}>
    <div className="auth-identity">
      <div className="auth-brand"><Image src="/app-icon-192.png" width={42} height={42} alt="" loading="eager" unoptimized/><span>PERSONAL<span>GYM</span>TRACK</span></div>
      <div className="auth-emblem" aria-hidden="true"><Image src="/app-icon-512.png" width={512} height={512} alt="" loading="eager" unoptimized/></div>
    </div>
    <div className="auth-pane"><div className="auth-box">
      <h1>{title}</h1>
      {children}
    </div></div>
  </main>;
}

export function AuthNavigation({active,t}:{active:'login'|'register';t:ReturnType<typeof authCopy>}){
  return <nav className="auth-switch" aria-label={t.account}>
    <Link href="/login" aria-current={active==='login'?'page':undefined}>{t.login}</Link>
    <Link href="/register" aria-current={active==='register'?'page':undefined}>{t.register}</Link>
  </nav>;
}

export async function AuthFields({password}:{password?:'current'|'new'}){
  const nl=await authLocale();
  const t=authCopy(nl);
  const key=turnstileSiteKey();
  return <>
    <label>{t.email}<input name="email" type="email" autoComplete="email" required maxLength={254}/></label>
    {password&&<AuthPassword label={t.password} kind={password} nl={nl}/>}
    {password==='new'&&<small>{t.passwordHint}</small>}
    {key&&<Turnstile siteKey={key} retry={t.retry}/>}
  </>;
}
