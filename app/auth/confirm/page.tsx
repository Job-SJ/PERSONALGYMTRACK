import {AuthPassword,AuthSubmit} from '../../../components/auth-controls';
import Link from 'next/link';
import {confirmEmailLink} from '../../actions';
import {AuthFrame,authLocale} from '../../../components/auth-frame';
import {authCopy} from '../../../lib/auth-copy';
import {registrationAvailability} from '../../../lib/supabase';

export default async function Confirm({searchParams}:{searchParams:Promise<{token_hash?:string;type?:string;status?:string}>}){
  const {token_hash,type,status}=await searchParams;
  const nl=await authLocale();
  const t=authCopy(nl);
  const passwordRequired=type==='invite';
  const closed=passwordRequired&&registrationAvailability()==='disabled';
  const valid=!closed&&typeof token_hash==='string'&&/^[A-Za-z0-9_-]{20,256}$/.test(token_hash)&&['email','signup','invite','recovery'].includes(type??'');
  const title=closed?t.registrationClosed:passwordRequired?t.accept:type==='recovery'?t.reset:t.verify;
  return <AuthFrame title={title}>
    {valid?<form action={confirmEmailLink} className="form">
      <input type="hidden" name="token_hash" value={token_hash}/>
      <input type="hidden" name="type" value={type}/>
      {passwordRequired&&<><AuthPassword label={t.newPassword} kind="new" nl={nl}/><small>{t.passwordHint}</small></>}
      {passwordRequired&&status==='password'&&<p role="alert">{t.passwordLength}</p>}
      <AuthSubmit pendingLabel={t.working}>{passwordRequired?t.accept:type==='recovery'?t.continue:t.verify}</AuthSubmit>
    </form>:!closed&&<p role="alert">{passwordRequired?t.invitationExpired:t.expired}</p>}
    <nav className="auth-links">
      {!valid&&!passwordRequired&&<Link href={type==='recovery'?'/reset':'/verify'}>{type==='recovery'?t.sendReset:t.resend}</Link>}
      <Link href="/login">{t.login}</Link>
    </nav>
  </AuthFrame>;
}
