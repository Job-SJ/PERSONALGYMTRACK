import {AuthPassword,AuthSubmit} from '../../../components/auth-controls';
import Link from 'next/link';
import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {finishPasswordRecovery} from '../../actions';
import {verifiedSession} from '../../../lib/supabase';
import {AuthFrame,authLocale} from '../../../components/auth-frame';
import {authCopy} from '../../../lib/auth-copy';

export default async function NewPassword({searchParams}:{searchParams:Promise<{status?:string}>}){
  const {client,user}=await verifiedSession();
  const [{data},jar,nl,{status}]=await Promise.all([client.auth.getClaims(),cookies(),authLocale(),searchParams]);
  const marker=jar.get('pgt-password-recovery')?.value;
  if(!marker||marker!==data?.claims.session_id) redirect('/reset?status=expired');
  const t=authCopy(nl);
  const factors=user.factors?.filter(factor=>factor.status==='verified'&&factor.factor_type==='totp')??[];
  return <AuthFrame title={t.reset}>
    <form action={finishPasswordRecovery} className="form">
      <AuthPassword label={t.newPassword} kind="new" nl={nl}/>
      <small>{t.passwordHint}</small>
      {factors.length>1&&<label>{t.authenticator}<select name="factor">{factors.map((factor,index)=>
        <option key={factor.id} value={factor.id}>{factor.friendly_name??t.authenticator+' '+(index+1)}</option>)}</select></label>}
      {factors.length>0&&<label>{t.code}<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required/></label>}
      {status&&<p role="alert">{status==='invalid'?t.passwordHint:t.failed}</p>}
      <AuthSubmit pendingLabel={t.working}>{t.savePassword}</AuthSubmit>
    </form>
    <nav className="auth-links"><Link href="/reset">{t.sendReset}</Link></nav>
  </AuthFrame>;
}
