import {expect,test} from '@playwright/test';

test.skip(process.env.PGT_AUTH_PUBLIC_E2E!=='1','Public registration fixture is opt-in.');

test('public registration handles rejected CAPTCHA and gives identical feedback for rapid repeats',async({page},info)=>{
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
  await attempt();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('security check');
  token='synthetic-accepted-token';
  for(let index=0;index<3;index++){
    await attempt();
    await expect(page.getByRole('status')).toHaveText(/If verification is needed/);
  }
});
