import {Turnstile} from '../../../components/turnstile';
import {authLocale} from '../../../components/auth-frame';
import {authCopy} from '../../../lib/auth-copy';
import {turnstileSiteKey} from '../../../lib/supabase';

export default async function Challenge(){
  const key=turnstileSiteKey();
  const t=authCopy(await authLocale());
  return <main className="auth-challenge">{key?<Turnstile siteKey={key} retry={t.retry} native/>:<p>{t.failed}</p>}</main>;
}
