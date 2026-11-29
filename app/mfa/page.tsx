import {AuthSubmit} from '../../components/auth-controls';
import {redirect} from 'next/navigation';
import {verifyMfa,logout} from '../actions';
import {verifiedSession} from '../../lib/supabase';
import {authCopy} from '../../lib/auth-copy';
import {authLocale,AuthFrame} from '../../components/auth-frame';
import {MfaEnrollment} from '../../components/mfa-enrollment';

export default async function Mfa({searchParams}:{searchParams:Promise<{status?:string}>}){
  const {client}=await verifiedSession();
  const [{status},factors,assurance,nl]=await Promise.all([
    searchParams,client.auth.mfa.listFactors(),client.auth.mfa.getAuthenticatorAssuranceLevel(),authLocale(),
  ]);
  const verified=factors.data?.totp??[];
  if(verified.length&&assurance.data?.currentLevel==='aal2') redirect('/app');
  const t=authCopy(nl);
  return <AuthFrame title={verified.length?t.mfaVerify:t.mfaSetup}>
    {factors.error?<p role="alert">{t.failed}</p>:verified.length?<form action={verifyMfa} className="form">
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
