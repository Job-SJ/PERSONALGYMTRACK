import Link from 'next/link';
import {resendVerification} from '../actions';
import {AuthFields,AuthFrame,authLocale} from '../../components/auth-frame';
import {authCopy} from '../../lib/auth-copy';

export default async function Verify({searchParams}:{searchParams:Promise<{sent?:string;status?:string}>}){
  const {sent,status}=await searchParams;
  const t=authCopy(await authLocale());
  return <AuthFrame title={t.verify}>
    {sent&&<p role="status">{sent==='signup'?t.confirmationAccepted:t.checkEmail}</p>}
    {status&&<p role="alert">{status==='expired'?t.expired:t.captcha}</p>}
    <form className="form" action={resendVerification}><AuthFields/><button className="button">{t.resend}</button></form>
    <nav className="auth-links"><Link href="/login">{t.login}</Link></nav>
  </AuthFrame>;
}
