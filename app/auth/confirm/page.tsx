import Link from 'next/link';
import {confirmEmailLink} from '../../actions';
import {AuthFrame,authLocale} from '../../../components/auth-frame';
import {authCopy} from '../../../lib/auth-copy';

export default async function Confirm({searchParams}:{searchParams:Promise<{token_hash?:string;type?:string}>}){
  const {token_hash,type}=await searchParams;
  const t=authCopy(await authLocale());
  const valid=typeof token_hash==='string'&&/^[A-Za-z0-9_-]{20,256}$/.test(token_hash)&&['email','signup','invite','recovery'].includes(type??'');
  const passwordRequired=type==='invite';
  const title=type==='invite'?t.accept:type==='recovery'?t.reset:t.verify;
  return <AuthFrame title={title}>
    {valid?<form action={confirmEmailLink} className="form">
      <input type="hidden" name="token_hash" value={token_hash}/>
      <input type="hidden" name="type" value={type}/>
      {passwordRequired&&<><label>{t.newPassword}<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={72} required/></label><small>{t.passwordHint}</small></>}
      <button className="button">{passwordRequired?t.savePassword:type==='recovery'?t.continue:t.verify}</button>
    </form>:<p role="alert">{t.expired}</p>}
    <nav className="auth-links"><Link href={type==='recovery'?'/reset':'/verify'}>{type==='recovery'?t.sendReset:t.resend}</Link></nav>
  </AuthFrame>;
}
