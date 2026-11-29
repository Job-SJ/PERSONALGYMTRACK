import Link from 'next/link';
import {redirect} from 'next/navigation';
import {register} from '../actions';
import {publicRegistration} from '../../lib/supabase';
import {AuthFields,AuthFrame,authLocale} from '../../components/auth-frame';
import {authCopy} from '../../lib/auth-copy';

export default async function Register({searchParams}:{searchParams:Promise<{status?:string}>}){
  if(!publicRegistration()) redirect('/login');
  const {status}=await searchParams;
  const t=authCopy(await authLocale());
  return <AuthFrame title={t.register}>
    <form className="form" action={register}>
      <AuthFields password="new"/>
      {status&&<p role="alert">{status==='captcha'?t.captcha:t.passwordHint}</p>}
      <button className="button">{t.register}</button>
    </form>
    <nav className="auth-links"><Link href="/login">{t.login}</Link></nav>
  </AuthFrame>;
}
