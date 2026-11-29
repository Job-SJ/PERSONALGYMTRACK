import {configured,publicRegistration,turnstileSiteKey} from '../../../../lib/supabase';

export function GET(){
  return Response.json({configured:configured(),registration:publicRegistration(),captcha:Boolean(turnstileSiteKey())},
    {headers:{'Cache-Control':'no-store'}});
}
