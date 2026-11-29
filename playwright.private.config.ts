import {defineConfig,devices} from '@playwright/test';

const executablePath=process.env.PGT_BROWSER_PATH;
const external=process.env.PGT_PRIVATE_E2E_BASE_URL;
// Turbopack HMR can reload the page repeatedly in the Windows workspace.
const mode=process.env.PGT_PRIVATE_E2E_DEV==='1'?'dev --webpack':'start';
const port=Number(process.env.PGT_PRIVATE_E2E_PORT??3141);
const fixturePort=port-1;
const baseURL='http://127.0.0.1:'+port;
const env={
  NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:'+fixturePort,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic_fixture',
  SUPABASE_SERVER_SECRET:'sb_secret_synthetic-fixture',
  INTEGRATION_KEYS:JSON.stringify({synthetic:Buffer.alloc(32,7).toString('base64url')}),
  INTEGRATION_ACTIVE_KEY:'synthetic',
  HEVY_API_KEY:'disabled',HEVY_OWNER_ID:'disabled',OPENROUTER_INSTANCE_KEY:'synthetic-test-provider-key',
  PGT_LOCAL_AUTH_SIGNUP:process.env.PGT_AUTH_PUBLIC_E2E??'0',
  PGT_REGISTRATION_MODE:process.env.PGT_AUTH_PUBLIC_E2E==='1'?'public':process.env.PGT_AUTH_DISABLED_E2E==='1'?'disabled':'invite',
  PGT_TURNSTILE_SITE_KEY:process.env.PGT_AUTH_PUBLIC_E2E==='1'?'synthetic-widget-site-key':'',
  NODE_OPTIONS:'--import=./e2e-private/fixture-provider.mjs',
  PGT_NOTIFICATION_JOB_SECRET:'disabled',VAPID_PUBLIC_KEY:'disabled',VAPID_PRIVATE_KEY:'disabled',VAPID_SUBJECT:'disabled',
};
export default defineConfig({
  testDir:'./e2e-private',workers:1,
  use:{baseURL:external??baseURL,launchOptions:{executablePath}},
  projects:[{name:'desktop',use:{...devices['Desktop Chrome']}},{name:'mobile',use:{...devices['Pixel 7']}}],
  webServer:external?undefined:[
    {command:`"${process.execPath}" e2e-private/fixture.mjs`,url:'http://127.0.0.1:'+fixturePort+'/health',
      env:{PGT_FIXTURE_LISTEN:'1',PGT_FIXTURE_PORT:String(fixturePort),PGT_AUTH_PUBLIC_E2E:process.env.PGT_AUTH_PUBLIC_E2E??'0'},timeout:20000},
    {command:`"${process.execPath}" node_modules/next/dist/bin/next ${mode} --hostname 127.0.0.1 --port ${port}`,url:baseURL+'/api/health',env,timeout:120000},
  ],
});
