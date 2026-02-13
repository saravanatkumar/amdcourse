import { test, expect } from '@playwright/test';

test('test', async ({ page }) => {
  await page.goto('https://login.amd.com/app/amd_accountamdcom_1/exk559qg7f4aW4yim697/sso/saml?SAMLRequest=fVLLbsIwEPyVyHewSUKaWASJgqoi9YEKbaVekDEbatWxU6%2FTx9%2FXBPo6tCev1rMz6xmPUNS64ZPWP5obeG4BffRWa4O8uyhJ6wy3AhVyI2pA7iVfTi4veNxnvHHWW2k1iSaI4LyyZmoNtjW4JbgXJeH25qIkj943yCkVUtrW%2BL6ot31pa7pXoNjQQFMpDbSx6AMISTQLaygj9oTf49rulPkaFk1DQ70%2BkoYydNcDCm9Pw2HxvDupUnGfvqs6K04oou3USDSflWSd5MNikIHM0ixNkkyImG3zHGCTsyoZbLMqrbKiCGDEFuYGvTC%2BJDGLsx6Le6xYDXKeMp4M%2B4zFDyQ6s05CZ2FJKqERSLQ4WnOqzFaZ3f8%2Bbg4g5Oer1aK3uF6uSHQHDrvnBwAZj%2Fbb824f9yOf%2F2nFZyhk%2FFcE4Ty2RvSHxEGv4VeBcz5bWK3kezTR2r5OHQgPJfGuBULHh6nf%2F2f8AQ%3D%3D&RelayState=https%3A%2F%2Faccount%2Eamd%2Ecom%2Fen%2Fmember%2Fai%2Ddev%2Dprogram%2Ehtml');
  await page.getByRole('textbox', { name: 'E-mail Address' }).click();
  await page.getByRole('textbox', { name: 'E-mail Address' }).fill('deepakkumar0uyu@gmail.com');
  await page.getByRole('textbox', { name: 'Password' }).dblclick();
  await page.getByRole('textbox', { name: 'Password' }).fill('Chunk@1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Accept Cookies' }).click();
  const page1Promise = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'View Courses ' }).click();
  const page1 = await page1Promise;
  await page1.getByRole('link', { name: 'Enter the AI Academy' }).click();
  await page1.goto('https://learning.amd.com/?tkn=4A5F0FB6-E270-4E9C-8AB2-8F7EAD3E8535#center-panel:main-ui-ai-academy');
  await page1.getByText('AI Developer', { exact: true }).click();
  await page1.getByText('AI Agents 101: Building AI').click();
  await page1.getByText('Learn More >').first().click();
  await page1.getByRole('button', { name: 'enroll' }).click();
  await page1.getByRole('link', { name: 'AI Agents 101: Building AI' }).click();
  const page2Promise = page1.waitForEvent('popup');
  await page1.getByRole('link', { name: 'Building AI Agents with MCP' }).click();
  const page2 = await page2Promise;
  await page2.locator('#ScormContent').contentFrame().locator('#uniqueDomId-67').click();
  await page2.locator('#ScormContent').contentFrame().getByRole('button', { name: 'Sidebar Toggle' }).click();
  await page2.locator('#ScormContent').contentFrame().getByRole('button', { name: 'Sidebar Toggle' }).click();
  await page1.goto('https://learning.amd.com/?tkn=4A5F0FB6-E270-4E9C-8AB2-8F7EAD3E8535#:cs171305');
});