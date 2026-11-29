import {expect,test} from '@playwright/test';
import type {Page} from '@playwright/test';

const publicMode=process.env.PGT_AUTH_PUBLIC_E2E==='1';
const disabledMode=process.env.PGT_AUTH_DISABLED_E2E==='1';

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
  await page.screenshot({path:info.outputPath('sign-in.png'),scale:'css'});
  await page.goto('/register');
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole('heading',{name:disabledMode?'Registration is currently closed.':'Access by invitation'})).toBeVisible();
  await page.getByRole('link',{name:'Sign in'}).click();
  await expect(page).toHaveURL(/\/login$/);
  const invite='/auth/confirm?type=invite&token_hash=synthetic-invite-'+info.project.name;
  await page.goto(invite);
  if(disabledMode){
    await expect(page.getByRole('heading',{name:'Registration is currently closed.'})).toBeVisible();
    return;
  }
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
