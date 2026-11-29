import {configured,registrationAvailability,turnstileSiteKey} from '../../../../lib/supabase';

export function GET(){
  const mode=registrationAvailability();
  return Response.json({configured:configured(),registration:mode==='public',mode,captcha:Boolean(turnstileSiteKey())},
    {headers:{'Cache-Control':'no-store'}});
}
