import Link from 'next/link';
import {deleteAccount,logout,savePreferredName} from '../../actions';
import {session} from '../../../lib/supabase';
import {authCopy} from '../../../lib/auth-copy';
import {authLocale,AuthFrame} from '../../../components/auth-frame';
import {MfaEnrollment} from '../../../components/mfa-enrollment';
import {AuthSubmit} from '../../../components/auth-controls';

export default async function Account({searchParams}:{searchParams:Promise<{status?:string}>}){
  const {client,user}=await session();
  const [{status},nl,{data:preferences,error}]=await Promise.all([
    searchParams,authLocale(),client.from('preferences').select('preferred_name,coach_use_name,theme').eq('user_id',user.id).maybeSingle(),
  ]);
  const t=authCopy(nl);
  const factors=user.factors?.filter(factor=>factor.factor_type==='totp'&&factor.status==='verified')??[];
  return <AuthFrame title={preferences?.preferred_name?t.account:t.personalize} theme={preferences?.theme}>
    {status==='saved'&&<p role="status">{t.saved}</p>}
    {(status==='failed'||error)&&<p role="alert">{t.failed}</p>}
    {!error&&<form action={savePreferredName} className="form">
      <label>{t.name}<input name="name" autoComplete="nickname" maxLength={50} defaultValue={preferences?.preferred_name??''}/></label>
      <label className="auth-checkbox"><input type="checkbox" name="coach" value="yes" defaultChecked={preferences?.coach_use_name}/>{t.coachName}</label>
      <AuthSubmit pendingLabel={t.working}>{t.save}</AuthSubmit>
    </form>}
    <nav className="auth-links auth-profile-links">
      <Link href="/app">{t.workspace}</Link><Link href="/app/goals">{t.goals}</Link>
      <Link href="/app/integrations">{t.hevy}</Link>
      <Link href="/app/coach">{t.coach}</Link>
      <Link href="/app/nutrition">{t.nutrition}</Link>
    </nav>
    <details className="auth-links"><summary>{t.recovery}</summary><p>{t.recoveryHint}</p><MfaEnrollment backup nl={nl}/></details>
    <details className="auth-links"><summary>{t.delete}</summary>
      <form action={deleteAccount} className="form">
        <p>{t.deleteWarning}</p>
        <label className="auth-checkbox"><input type="checkbox" name="confirm" value="yes" required/>{t.deleteConfirm}</label>
        {factors.length>1&&<label>{t.authenticator}<select name="factor">{factors.map((factor,index)=>
          <option key={factor.id} value={factor.id}>{factor.friendly_name??t.authenticator+' '+(index+1)}</option>)}</select></label>}
        <label>{t.code}<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required/></label>
        <button className="button secondary">{t.delete}</button>
      </form>
    </details>
    <form className="auth-links" action={logout}><button className="quiet">{t.logout}</button></form>
  </AuthFrame>;
}
