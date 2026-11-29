import {AuthSubmit} from '../../components/auth-controls';
import {redirect} from 'next/navigation';
import {verifyMfa,logout} from '../actions';
import {hasWorkspaceAssurance,verifiedSession,verifiedTotpFactors} from '../../lib/supabase';
import {authCopy} from '../../lib/auth-copy';
import {authLocale,AuthFrame} from '../../components/auth-frame';
import {MfaEnrollment} from '../../components/mfa-enrollment';

export default async function Mfa({searchParams}:{searchParams:Promise<{status?:string}>}){
  const {client,user}=await verifiedSession();
  if(await hasWorkspaceAssurance(client,user)) redirect('/app');
  const [{status},nl]=await Promise.all([searchParams,authLocale()]);
  const verified=verifiedTotpFactors(user);
  const t=authCopy(nl);
  return <AuthFrame title={verified.length?t.mfaVerify:t.mfaSetup}>
    {verified.length?<form action={verifyMfa} className="form">
      {verified.length>1&&<label>{t.authenticator}<select name="factor">{verified.map((factor,index)=>
        <option key={factor.id} value={factor.id}>{factor.friendly_name??t.authenticator+' '+(index+1)}</option>)}</select></label>}
      <label>{t.code}<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required/></label>
      {status&&<p role="alert">{t.failed}</p>}
      <AuthSubmit pendingLabel={t.working}>{t.verifyCode}</AuthSubmit>
      <small>{t.recoveryHint}</small>
    </form>:<MfaEnrollment nl={nl}/>}
    <form className="auth-links" action={logout}><button className="quiet">{t.logout}</button></form>
  </AuthFrame>;
}
