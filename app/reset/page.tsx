import {AuthSubmit} from '../../components/auth-controls';
import Link from 'next/link';
import {sendReset} from '../actions';
import {AuthFields,AuthFrame,authLocale} from '../../components/auth-frame';
import {authCopy} from '../../lib/auth-copy';

export default async function Reset({searchParams}:{searchParams:Promise<{sent?:string;status?:string}>}){
  const {sent,status}=await searchParams;
  const t=authCopy(await authLocale());
  return <AuthFrame title={t.reset}>
    {sent&&<p role="status">{t.resetSent}</p>}
    {status&&<p role="alert">{status==='captcha'?t.captcha:status==='expired'?t.expired:status==='invite-password'?t.invitationPasswordFailed:t.failed}</p>}
    <form className="form" action={sendReset}><AuthFields/><AuthSubmit pendingLabel={t.working}>{t.sendReset}</AuthSubmit></form>
    <nav className="auth-links"><Link href="/login">{t.login}</Link></nav>
  </AuthFrame>;
}
