import {afterEach,expect,it,vi} from 'vitest';
import {authCookieOptions,registrationAvailability,registrationMode} from '../lib/connection-env';
import {searchFoods} from '../app/nutrition-actions';

vi.mock('../lib/supabase',()=>({session:vi.fn().mockResolvedValue({})}));
vi.mock('server-only',()=>({}));

afterEach(()=>vi.unstubAllGlobals());

it('marks production auth cookies secure and keeps both modes HTTP-only and SameSite Lax',()=>{
  expect(authCookieOptions(true)).toEqual({secure:true,httpOnly:true,sameSite:'lax'});
  expect(authCookieOptions(false)).toEqual({secure:false,httpOnly:true,sameSite:'lax'});
});

it('rejects Open Food Facts redirects and returns a generic connection error',async()=>{
  const transport=vi.fn().mockRejectedValue(new TypeError('Synthetic network error'));
  vi.stubGlobal('fetch',transport);
  expect(await searchFoods('barcode','12345678')).toEqual({
    error:'Open Food Facts could not be reached. You can still log a custom food.',
  });
  expect(transport).toHaveBeenCalledOnce();
  expect(transport).toHaveBeenCalledWith(expect.objectContaining({hostname:'world.openfoodfacts.org'}),
    expect.objectContaining({redirect:'error',signal:expect.any(AbortSignal)}));
});

it('requires explicit registration mode even if a legacy public signup flag is set',()=>{
  expect(registrationMode({})).toBe('invite');
  expect(registrationMode({PGT_PUBLIC_REGISTRATION:'true'})).toBe('invite');
  expect(registrationMode({PGT_REGISTRATION_MODE:'typo',PGT_PUBLIC_REGISTRATION:'true'})).toBe('invite');
  expect(registrationMode({PGT_REGISTRATION_MODE:'disabled'})).toBe('disabled');
  expect(registrationMode({PGT_REGISTRATION_MODE:'public'})).toBe('public');
});

it('keeps public registration closed on hosted Auth even when local signup flags are present',()=>{
  const env={
    PGT_REGISTRATION_MODE:'public',PGT_LOCAL_AUTH_SIGNUP:'1',PGT_TURNSTILE_SITE_KEY:'synthetic-site-key',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic',
    NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54321',
  };
  expect(registrationAvailability(env)).toBe('public');
  expect(registrationAvailability({...env,PGT_LOCAL_AUTH_SIGNUP:'0'})).toBe('disabled');
  expect(registrationAvailability({...env,PGT_TURNSTILE_SITE_KEY:''})).toBe('disabled');
  expect(registrationAvailability({...env,NEXT_PUBLIC_SUPABASE_URL:'https://example.supabase.co'})).toBe('disabled');
});
