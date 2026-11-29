import {cookies,headers} from 'next/headers';
import {Dumbbell} from 'lucide-react';
import {authCopy} from '../lib/auth-copy';
import {localeCookie} from '../lib/format';
import {turnstileSiteKey} from '../lib/supabase';
import {Turnstile} from './turnstile';

export async function authLocale(){
  const language=(await cookies()).get(localeCookie)?.value??(await headers()).get('accept-language')?.split(',')[0];
  return Boolean(language?.toLowerCase().startsWith('nl'));
}

export async function AuthFrame({title,children}:{title:string;children:React.ReactNode}){
  return <main className="auth auth-flow" lang={await authLocale()?'nl':'en'}><div className="auth-box">
    <Dumbbell size={28}/><p className="eyebrow">PERSONALGYMTRACK</p><h1>{title}</h1>
    {children}
  </div></main>;
}

export async function AuthFields({password}:{password?:'current'|'new'}){
  const t=authCopy(await authLocale());
  const key=turnstileSiteKey();
  return <>
    <label>{t.email}<input name="email" type="email" autoComplete="email" required maxLength={254}/></label>
    {password&&<label>{t.password}<input name="password" type="password" autoComplete={password+'-password'} required
      minLength={password==='new'?12:undefined} maxLength={password==='new'?72:1024}/></label>}
    {password==='new'&&<small>{t.passwordHint}</small>}
    {key&&<Turnstile siteKey={key} retry={t.retry}/>}
  </>;
}
