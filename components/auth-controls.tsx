'use client';

import {Eye,EyeOff} from 'lucide-react';
import {useState} from 'react';
import {useFormStatus} from 'react-dom';
import {authCopy} from '../lib/auth-copy';

export function AuthPassword({label,kind,nl}:{label:string;kind:'current'|'new';nl:boolean}){
  const [visible,setVisible]=useState(false);
  const t=authCopy(nl);
  return <div className="auth-password">
    <label>{label}<input name="password" type={visible?'text':'password'} autoComplete={kind+'-password'} required
      spellCheck={false} autoCapitalize="none" minLength={kind==='new'?12:undefined} maxLength={kind==='new'?72:1024}/></label>
    <button type="button" aria-label={visible?t.hidePassword:t.showPassword} className="auth-password-toggle" onClick={()=>setVisible(value=>!value)}>
      {visible?<EyeOff size={19} aria-hidden="true"/>:<Eye size={19} aria-hidden="true"/>}
    </button>
  </div>;
}

export function AuthSubmit({children,pendingLabel}:{children:string;pendingLabel:string}){
  const {pending}=useFormStatus();
  return <button className="button" disabled={pending} aria-busy={pending}>{pending?pendingLabel:children}</button>;
}
