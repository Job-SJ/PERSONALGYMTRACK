import {AuthSubmit} from '../../components/auth-controls';
import Link from 'next/link';
import {login} from '../actions';
import {configured,registrationAvailability} from '../../lib/supabase';
import {AuthFields,AuthFrame,AuthNavigation,authLocale} from '../../components/auth-frame';
import {authCopy} from '../../lib/auth-copy';

export default async function Login({searchParams}:{searchParams:Promise<{status?:string}>}){
  const {status}=await searchParams;
  const t=authCopy(await authLocale());
  const mode=registrationAvailability();
  return <AuthFrame title={t.login}>{!configured()?
    <p>Configure Supabase locally to enable sign-in. <Link href="/">View the setup dashboard</Link></p>:
    <>
      {mode==='public'&&<AuthNavigation active="login" t={t}/>}
      <form action={login} className="form">
        <AuthFields password="current"/>
        {status==='reset'&&<p role="status">{t.resetDone}</p>}
        {status==='failed'&&<p role="alert">{t.loginFailed}</p>}
        {status==='captcha'&&<p role="alert">{t.captcha}</p>}
        <AuthSubmit pendingLabel={t.working}>{t.login}</AuthSubmit>
      </form>
      <nav className="auth-links">
        <Link href="/reset">{t.forgot}</Link>
        {(mode==='public'||status==='failed')&&<Link href="/verify">{t.verify}</Link>}
      </nav>
      {mode==='invite'&&<p className="auth-note">{t.invitationRequired}</p>}
    </>}
  </AuthFrame>;
}
