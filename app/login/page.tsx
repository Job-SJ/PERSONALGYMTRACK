import Link from 'next/link';
import {login} from '../actions';
import {configured,publicRegistration,registrationMode} from '../../lib/supabase';
import {AuthFields,AuthFrame,authLocale} from '../../components/auth-frame';
import {authCopy} from '../../lib/auth-copy';

export default async function Login({searchParams}:{searchParams:Promise<{status?:string}>}){
  const {status}=await searchParams;
  const t=authCopy(await authLocale());
  return <AuthFrame title={t.welcome}>{!configured()?
    <p>Configure Supabase locally to enable sign-in. <Link href="/">View the setup dashboard</Link></p>:
    <>
      <form action={login} className="form">
        <AuthFields password="current"/>
        {status==='reset'&&<p role="status">{t.resetDone}</p>}
        {status==='failed'&&<p role="alert">{t.loginFailed}</p>}
        {status==='captcha'&&<p role="alert">{t.captcha}</p>}
        <button className="button">{t.login}</button>
      </form>
      <nav className="auth-links">
        <Link href="/reset">{t.forgot}</Link><Link href="/verify">{t.verify}</Link>
        {publicRegistration()?<Link href="/register">{t.register}</Link>:registrationMode()==='invite'?<small>{t.invite}</small>:null}
      </nav>
    </>}
  </AuthFrame>;
}
