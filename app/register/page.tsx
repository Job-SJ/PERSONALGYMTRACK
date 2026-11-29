import {AuthSubmit} from '../../components/auth-controls';
import Link from 'next/link';
import {register} from '../actions';
import {registrationAvailability} from '../../lib/supabase';
import {AuthFields,AuthFrame,AuthNavigation,authLocale} from '../../components/auth-frame';
import {authCopy} from '../../lib/auth-copy';

export default async function Register({searchParams}:{searchParams:Promise<{status?:string}>}){
  const {status}=await searchParams;
  const t=authCopy(await authLocale());
  const mode=registrationAvailability();
  if(mode!=='public') return <AuthFrame title={mode==='invite'?t.invite:t.registrationClosed}>
    {mode==='invite'&&<p>{t.invitationRequired}</p>}
    <Link className="button" href="/login">{t.login}</Link>
  </AuthFrame>;
  return <AuthFrame title={t.register}>
    <AuthNavigation active="register" t={t}/>
    <form className="form" action={register}>
      <AuthFields password="new"/>
      {status&&<p role="alert">{status==='captcha'?t.captcha:status==='invalid'?t.passwordLength:t.registrationFailed}</p>}
      <AuthSubmit pendingLabel={t.working}>{t.register}</AuthSubmit>
    </form>
  </AuthFrame>;
}
