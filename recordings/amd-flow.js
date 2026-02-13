import { test, expect } from '@playwright/test';

test('test', async ({ page }) => {
  await page.goto('https://login.amd.com/app/amd_accountamdcom_1/exk559qg7f4aW4yim697/sso/saml?SAMLRequest=fVLLbsIwEPyVyHew40JSLIJEQVWR%2BkCFtlIvyDgLWHXs1Ov08fc1gb4O7cmr9ezMesZDlJWpxbgJO3sLzw1gSN4qY1G0FwVpvBVOokZhZQUoghKL8dWl4F0mau%2BCU86QZIwIPmhnJ85iU4FfgH%2FRCu5uLwuyC6FGQalUyjU2dGVVdpWr6F6BYk0jzUYboLXDEEFIkmlcQ1u5J%2FweN26r7dewrGsa69WRNJaxu0opvD31%2B4Pnbb7pyYfeu66yQU4RXatGktm0ICu1YWoNJcuBQZpmKs16POdr4Kpcn6R5JksO%2FSyCERuYWQzShoJwxrMO4x02WKangmeiz7qM8UeSnDuvoLWwIBtpEEgyP1pzpm2p7fZ%2FH9cHEIqL5XLemd8sliS5B4%2Ft8yOAjIb77UW7j%2F%2BRz%2F%2B08jMUMvorgngeW0P6Q%2BKgV4vryDmbzp3R6j0ZG%2BNeJx5kgIIE3wCho8PU7%2F8z%2BgA%3D&RelayState=https%3A%2F%2Faccount%2Eamd%2Ecom%2Fen%2Fmember%2Fai%2Ddev%2Dprogram%2Ehtml');
  await page.locator('div').nth(5).click();
  await page.getByRole('textbox', { name: 'E-mail Address' }).click();
  await page.getByRole('textbox', { name: 'E-mail Address' }).fill('https://learning.amd.com/ScormEngineInterface/defaultui/deliver.aspx?preventRightClick=False&cc=en-GB&configuration=0&ieCompatibilityMode=none&registration=CourseId%7c171306!InstanceId%7c0!LessonId%7c234291!LessonResourceId%7c421157!ResourceId%7c421157!UserId%7cD82DE5B1C77A46F0B0FF56684B0E3001&package=LessonResourceId%7c421157!VersionId%7c0&tracking=True&forceReview=False&nc=0.7020885463947477');
  await page.getByRole('textbox', { name: 'E-mail Address' }).click({
    modifiers: ['ControlOrMeta']
  });
  await page.getByRole('textbox', { name: 'E-mail Address' }).dblclick();
  await page.getByRole('textbox', { name: 'E-mail Address' }).dblclick();
  await page.getByRole('textbox', { name: 'E-mail Address' }).fill('https://learning.amd.com/ScormEngineInterface/defaultui/deliver.aspx?preventRightClick=False&cc=en-GB&configuration=0&ieCompatibilityMode=none&registration=CourseId%7c171306!InstanceId%7c0!LessonId%7c234291!LessonResourceId%7c421157!ResourceId%7c421157!UserId%7cD82DE5B1C77A46F0B0FF56684B0E3001&package=LessonResourceI0.7020885463947477');
  await page.getByRole('textbox', { name: 'E-mail Address' }).dblclick();
  await page.getByRole('textbox', { name: 'E-mail Address' }).fill('https://learning.amd.com/ScormEngineInterface/defaultui/deliver.aspx?preventRightClick=False&cc=en-GB&configuration=0&ieCompatibilityMode=none&registration=CourseId%7c171306!InstanceId%7c0!LessonId%7c234291!LessonResourceId%7c421157!ResourceId%7c421157!UserId%7cD82DE5B1C77A46F0B0FF56684B0E3001&package=');
  await page.getByRole('textbox', { name: 'E-mail Address' }).dblclick();
  await page.getByRole('textbox', { name: 'E-mail Address' }).fill('https://learning.amd.com/ScormEngineInterface/defaultui/deliver.aspx?preventRightClick=False&cc=en-GB&configuration=0&ieCompatibilityMode=none&registration=CourseId%7c171306!InstanceId%7c0!LessonId%7c234291!LessonResourceId%7c421157!ResourceId%7c421157!UserId%&package=');
  await page.getByRole('textbox', { name: 'E-mail Address' }).dblclick();
  await page.getByRole('textbox', { name: 'E-mail Address' }).fill('https://learning.amd.com/ScormEngineInterface/defaultui/deliver.aspx?preventRightClick=False&cc=en-GB&configuration=0&ieCompatibilityMode=none&registration=CourseId%7c171306!InstanceId%7c0!LessonId%7c234291!LessonResourceId%7c421157!ResourceId%!UserId%&package=');
  await page.getByRole('textbox', { name: 'E-mail Address' }).click();
  await page.getByRole('textbox', { name: 'E-mail Address' }).dblclick();
  await page.getByRole('textbox', { name: 'E-mail Address' }).press('ControlOrMeta+a');
  await page.getByRole('textbox', { name: 'E-mail Address' }).fill('aryanpatel08610861@gmail.com');
  await page.getByRole('textbox', { name: 'Password' }).click();
  await page.getByRole('textbox', { name: 'Password' }).fill('Germany@9876');
  await page.locator('span').nth(4).click();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Accept Cookies' }).click();
  const page1Promise = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'View Courses ' }).click();
  const page1 = await page1Promise;
  await page1.getByRole('link', { name: 'Enter the AI Academy' }).click();
  await page1.goto('https://learning.amd.com/?tkn=60847539-91C7-4AE1-8786-99A15855F1AB#center-panel:main-ui-ai-academy');
  await page1.getByText('AI Developer', { exact: true }).click();
  await page1.getByText('Learn More >').first().click();
  await page1.getByRole('link', { name: 'AI Agents 101: Building AI' }).click();
  const page2Promise = page1.waitForEvent('popup');
  await page1.getByRole('link', { name: 'Building AI Agents with MCP' }).click();
  const page2 = await page2Promise;
  await page2.locator('#ScormContent').contentFrame().locator('#uniqueDomId-89').click();
  await page2.locator('#ScormContent').contentFrame().getByRole('region', { name: 'playback controls' }).click();
  await page3.goto('https://learning.amd.com/ScormEngineInterface/defaultui/deliver.aspx?preventRightClick=False&cc=en-GB&configuration=0&ieCompatibilityMode=none&registration=CourseId%7c171305!InstanceId%7c0!LessonId%7c234288!LessonResourceId%7c421096!ResourceId%7c421096!UserId%7cD82DE5B1C77A46F0B0FF56684B0E3001&package=LessonResourceId%7c421096!VersionId%7c0&tracking=True&forceReview=False&nc=0.394525135801309');
  await page3.locator('#ScormContent').contentFrame().getByRole('button', { name: 'Resume' }).click();
  await page3.locator('#ScormContent').contentFrame().getByRole('region', { name: 'playback controls' }).click();
  await page3.locator('#ScormContent').contentFrame().getByRole('region', { name: 'playback controls' }).dblclick();
  await page3.locator('#ScormContent').contentFrame().getByRole('region', { name: 'playback controls' }).click();
});