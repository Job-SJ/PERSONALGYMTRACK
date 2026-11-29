'use client';
import {useActionState} from 'react';
import Image from 'next/image';
import {enrollMfa,confirmMfa} from '../app/actions';
import {authCopy} from '../lib/auth-copy';

export function MfaEnrollment({backup=false,nl=false}:{backup?:boolean;nl?:boolean}){
  const [state,action,busy]=useActionState(enrollMfa,null);
  const [verification,confirm,checking]=useActionState(confirmMfa,null);
  const t=authCopy(nl);
  if(state?.secret) return <form className="form" action={confirm}>
    <p>{t.setupHint}</p>
    {state.qr?.startsWith('data:image/svg+xml;')&&<Image className="auth-qr" src={state.qr} width={148} height={148} alt={t.qr} unoptimized/>}
    <code className="secret-code">{state.secret}</code>
    <input type="hidden" name="factor" value={state.id}/>
    <label>{t.code}<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required/></label>
    {verification?.error&&<p role="alert">{t.failed}</p>}
    <button className="button" disabled={checking} aria-busy={checking}>{checking?t.working:t.verifyCode}</button>
  </form>;
  return <form className="form" action={action}>
    {!backup&&<p>{t.setupIntro}</p>}
    <button className={'button'+(backup?' secondary':'')} disabled={busy} aria-busy={busy}>{busy?t.working:backup?t.addBackup:t.setup}</button>
    {state?.error&&<p role="alert">{t.failed}</p>}
  </form>;
}
