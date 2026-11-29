import {expect,test} from '@playwright/test';
import type {Page} from '@playwright/test';

const publicMode=process.env.PGT_AUTH_PUBLIC_E2E==='1';
const disabledMode=process.env.PGT_AUTH_DISABLED_E2E==='1';

test.beforeEach(async({page},info)=>{
  await page.setViewportSize(info.project.name==='mobile'?{width:390,height:844}:{width:1440,height:960});
});

async function enroll(page:Page){
  await expect(page).toHaveURL(/\/mfa$/);
  await expect(page.getByRole('heading',{name:'Set up two-step verification'})).toBeVisible();
  await page.getByRole('button',{name:'Set up authenticator'}).click();
  await page.getByLabel('Authenticator code').fill('000000');
  await page.getByRole('button',{name:'Verify code'}).click();
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await page.getByLabel('Authenticator code').fill('123456');
  await page.getByRole('button',{name:'Verify code'}).click();
  await expect(page).toHaveURL(/\/app$/);
}

test('closed registration explains access and an emailed invite leads to MFA',async({page},info)=>{
  test.skip(publicMode);
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('link',{name:'Create an account'})).toHaveCount(0);
  await expect(page.getByText('You’ll need an invitation.',{exact:false})).toHaveCount(disabledMode?0:1);
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Email address')).toBeFocused();
  await page.getByLabel('Password',{exact:true}).fill('synthetic-password');
  await page.getByRole('button',{name:'Show password'}).click();
  await expect(page.getByLabel('Password',{exact:true})).toHaveAttribute('type','text');
  await page.getByRole('button',{name:'Hide password'}).click();
  await expect(page.getByLabel('Password',{exact:true})).toHaveAttribute('type','password');
  await page.getByLabel('Password',{exact:true}).clear();
  await page.getByLabel('Email address').focus();
  await page.locator('.auth-brand img').evaluate((image:HTMLImageElement)=>image.decode());
  if(info.project.name==='desktop') await page.locator('.auth-emblem img').evaluate((image:HTMLImageElement)=>image.decode());
  await page.screenshot({path:info.outputPath('sign-in.png'),scale:'css'});
  await page.goto('/register');
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole('heading',{name:disabledMode?'Registration is currently closed.':'Access by invitation'})).toBeVisible();
  await page.screenshot({path:info.outputPath('registration-availability.png'),scale:'css'});
  await page.getByRole('link',{name:'Sign in'}).click();
  await expect(page).toHaveURL(/\/login$/);
  const invite='/auth/confirm?type=invite&token_hash=synthetic-invite-'+info.project.name;
  await page.goto(invite);
  if(disabledMode){
    await expect(page.getByRole('heading',{name:'Registration is currently closed.'})).toBeVisible();
    return;
  }
  await page.screenshot({path:info.outputPath('accept-invitation.png'),scale:'css'});
  await page.getByLabel('New password').fill('synthetic-password');
  await page.getByRole('button',{name:'Accept your invitation'}).click();
  await enroll(page);
  await page.goto('/app/account');
  await page.getByRole('button',{name:'Sign out'}).click();
  await page.goto(invite);
  await page.getByLabel('New password').fill('synthetic-password');
  await page.getByRole('button',{name:'Accept your invitation'}).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Contact the person who invited you.');
  await expect(page).not.toHaveURL(/token_hash/);
  await page.screenshot({path:info.outputPath('expired-invitation.png'),scale:'css'});
});

test('saved appearance, Dutch labels and sign-in submission feedback',async({page},info)=>{
  test.skip(publicMode||disabledMode);
  await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await page.goto('/login');
  await expect(page.locator('main')).toHaveClass(/theme-dark/);
  await page.getByLabel('Email address').fill('one@example.invalid');
  await page.getByLabel('Password',{exact:true}).fill('synthetic-password');
  let release=()=>{};
  const held=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/login',async route=>{
    if(route.request().method()==='POST') await held;
    await route.continue();
  });
  try{
    await page.getByRole('button',{name:'Sign in'}).click();
    const pending=page.getByRole('button',{name:'Please wait…'});
    await expect(pending).toBeDisabled();
    await expect(pending).toHaveAttribute('aria-busy','true');
    await page.screenshot({path:info.outputPath('sign-in-pending.png'),scale:'css'});
  }finally{release();}
  await expect(page).toHaveURL(/\/app$/);
  await page.goto('/app/settings');
  await page.getByLabel('Theme').selectOption('light');
  await page.getByLabel('Number and date format').selectOption('nl-NL');
  await page.getByRole('button',{name:'Save appearance'}).click();
  await expect(page.getByRole('status')).toContainText('Preferences saved.');
  await page.goto('/login');
  await expect(page.locator('main')).toHaveClass(/theme-light/);
  await expect(page.getByRole('heading',{name:'Inloggen'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Wachtwoord tonen'})).toBeVisible();
  await page.screenshot({path:info.outputPath('sign-in-light-nl.png'),scale:'css'});
  await page.goto('/app/settings');
  await page.getByLabel('Theme').selectOption('dark');
  await page.getByRole('button',{name:'Save appearance'}).click();
  await expect(page.getByRole('status')).toContainText('Preferences saved.');
});

test('public registration handles rejected CAPTCHA and gives identical feedback for rapid repeats',async({page},info)=>{
  test.skip(!publicMode);
  let token='synthetic-rejected-token';
  await page.route('https://challenges.cloudflare.com/**',route=>route.fulfill({
    contentType:'application/javascript',
    body:`window.turnstile = {
      render(node, options) {
        const field = document.createElement('input');
        field.type = 'hidden';
        field.name = 'cf-turnstile-response';
        field.value = ${JSON.stringify(token)};
        node.append(field);
        options.callback(field.value);
        return 'synthetic-widget';
      },
      remove() { document.querySelector('input[name="cf-turnstile-response"]')?.remove(); }
    };`,
  }));
  const attempt=async()=>{
    await page.goto('/register');
    await page.getByLabel('Email address').fill('signup-'+info.project.name+'@example.invalid');
    await page.getByLabel('Password',{exact:true}).fill('synthetic-password');
    await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(token);
    await page.getByRole('button',{name:'Create an account'}).click();
  };
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole('link',{name:'Create an account'}).click();
  await expect(page.getByRole('link',{name:'Create an account'})).toHaveAttribute('aria-current','page');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('create-account.png'),scale:'css'});
  await page.getByRole('link',{name:'Sign in'}).click();
  await expect(page).toHaveURL(/\/login$/);
  await attempt();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('security check');
  await page.screenshot({path:info.outputPath('registration-error.png'),scale:'css'});
  token='synthetic-accepted-token';
  for(let index=0;index<3;index++){
    await attempt();
    await expect(page.getByRole('status')).toHaveText(/Check your inbox for a confirmation link/);
  }
  await page.screenshot({path:info.outputPath('verification-email.png'),scale:'css'});
  await page.goto('/app');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email address').fill('signup-'+info.project.name+'@example.invalid');
  await page.getByLabel('Password',{exact:true}).fill('synthetic-password');
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(token);
  await page.getByRole('button',{name:'Sign in'}).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('verify your email');
  await page.goto('/auth/confirm?type=email&token_hash=synthetic-confirm-signup-'+info.project.name);
  await page.getByRole('button',{name:'Verify your email'}).click();
  await enroll(page);
});
