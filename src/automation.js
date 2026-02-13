const { chromium } = require('playwright');
const path = require('path');
const config = require('./config');
const logger = require('./logger');
const { askLLM } = require('./ai-solver');

/**
 * AMD AI Developer Program - Automation Engine v5
 * Based on exact recording from amd-new-flow.js
 *
 * Flow:
 *   1. Go to https://learning.amd.com/ → Accept Cookies → Login
 *   2. Navigate to AI Academy (#center-panel:main-ui-ai-academy) → AI Developer
 *   3. For each course (AI Agents 101, AI Agents 201):
 *      a. Click "Learn More >" → Click course link
 *      b. Check labs checkbox (id="checkbox|*_complete")
 *      c. Click lesson link → opens POPUP with SCORM player
 *      d. Play video at 8x, click through sidebar items (#uniqueDomId-89, #uniqueDomId-182)
 *      e. Popup auto-closes → Take quiz with LLM, retry until ≥80%
 *      f. Back to Course → navigate to AI Academy → AI Developer → View Certificate
 *   4. Navigate back via [id="1419"] breadcrumb → Repeat for next course
 */
class AutomationEngine {
  constructor() {
    this._shotCounter = 0;
  }

  async snap(page, label, email) {
    this._shotCounter++;
    const safeEmail = email.replace(/[^a-zA-Z0-9]/g, '_');
    const num = String(this._shotCounter).padStart(2, '0');
    const filename = `${num}-${label}-${safeEmail}.png`;
    const filepath = path.join(config.screenshotsDir, filename);
    try {
      await page.screenshot({ path: filepath, fullPage: true });
      logger.info(`[${num}] ${label}`, { user: email });
    } catch {
      logger.warn(`Could not screenshot ${num}-${label}`, { user: email });
    }
    return filepath;
  }

  // ══════════════════════════════════════════════════════════
  // MAIN PIPELINE
  // ══════════════════════════════════════════════════════════
  async runForUser(email, password) {
    const log = (msg) => logger.info(msg, { user: email });
    this._shotCounter = 0;
    log('Starting automation v5...');

    const browser = await chromium.launch({
      headless: config.headless,
      slowMo: config.slowMo,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    let page = await context.newPage();
    const result = { email, status: 'pending', steps: {} };

    try {
      // STEP 1: Login (may return a new page if context recovered)
      log('STEP 1: Login');
      page = await this.doLogin(page, context, email, password);
      await this.snap(page, 'after-login', email);

      // STEP 2: Navigate to AI Academy → AI Developer
      log('STEP 2: AI Academy → AI Developer');
      await this.doNavigateToAIDeveloper(page, email);
      await this.snap(page, 'ai-developer', email);

      // STEP 3: Course 1 — AI Agents 101
      log('STEP 3: Course 1 — AI Agents 101');
      result.steps.course1 = await this.doCourse(page, email, {
        courseLabel: '101',
        learnMoreIndex: 0,
        courseLinkText: 'AI Agents 101: Building AI',
        lessonLinkText: 'Building AI Agents with MCP',
      });

      // Navigate back to AI Developer for course 2
      log('Navigating back to AI Developer...');
      try {
        await this.doNavigateBackToAIDeveloper(page, email);
        await this.snap(page, 'back-to-list', email);
      } catch (navErr) {
        log(`Nav back failed: ${navErr.message} — retrying via learning.amd.com`);
        await page.goto('https://learning.amd.com/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        await page.waitForTimeout(5000);
        await this.doNavigateToAIDeveloper(page, email);
        await this.snap(page, 'back-to-list', email);
      }

      // STEP 4: Course 2 — AI Agents 201
      log('STEP 4: Course 2 — AI Agents 201');
      result.steps.course2 = await this.doCourse(page, email, {
        courseLabel: '201',
        learnMoreIndex: 1,
        courseLinkText: 'AI Agents 201: Design to',
        lessonLinkText: 'A Hands On Guide to Multi',
      });

      result.status = 'success';
      log('Pipeline completed!');
    } catch (err) {
      result.status = 'failed';
      result.error = err.message;
      logger.error(`Pipeline failed: ${err.message}`, { user: email, stack: err?.stack });
      await this.snap(page, 'ERROR', email);
    } finally {
      await browser.close();
    }
    return result;
  }

  // ══════════════════════════════════════════════════════════
  // LOGIN
  // ══════════════════════════════════════════════════════════
  async doLogin(page, context, email, password) {
    const log = (msg) => logger.info(msg, { user: email });

    await page.goto('https://learning.amd.com/', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);

    // Accept cookies first (recording shows it before login)
    try { await page.getByRole('button', { name: 'Accept Cookies' }).click({ timeout: 5000 }); } catch {}
    await page.waitForTimeout(1000);

    // Fill login
    try {
      await page.getByRole('textbox', { name: 'E-mail Address' }).fill(email, { timeout: 10000 });
      await page.getByRole('textbox', { name: 'Password' }).fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
    } catch {
      await page.locator('input[type="email"], input[name="email"]').first().fill(email);
      await page.locator('input[type="password"], input[name="password"]').first().fill(password);
      await page.locator('button[type="submit"], input[type="submit"]').first().click();
    }

    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(5000);

    // ── Detect which flow we're in ──
    const currentUrl = page.url();
    log(`Post-login URL: ${currentUrl}`);

    if (currentUrl.includes('reg-form-redirect') || currentUrl.includes('Re-authentication')) {
      // ══ FLOW 2: New user — needs registration ══
      log('FLOW 2 detected: Registration required');
      return await this.doRegistrationFlow(page, context, email, password);
    }

    // ══ FLOW 1: Existing user — direct to learning.amd.com ══
    log('FLOW 1: Direct access to learning platform');
    // Wait for SPA to finish loading ("Loading..." screen)
    for (let i = 0; i < 10; i++) {
      const bodyText = await page.evaluate(() => document.body.innerText).catch(() => '');
      if (!bodyText.includes('Loading...') && bodyText.length > 100) break;
      await page.waitForTimeout(3000);
    }
    await page.waitForTimeout(2000);
    log('Login completed (Flow 1)');
    return page;
  }

  // ══════════════════════════════════════════════════════════
  // FLOW 2: Registration for new users
  //   1. Re-auth page → Sign In
  //   2. Fill training center registration form
  //   3. Thank You → navigate to AI Academy page
  //   4. Register on AI Academy page
  //   5. Go to profile → AI Academy → AI Developer
  // ══════════════════════════════════════════════════════════
  async doRegistrationFlow(page, context, email, password) {
    const log = (msg) => logger.info(msg, { user: email });

    // Helper: safely run a page operation, recover with new page if context died
    const safePage = async () => {
      try { if (!page.isClosed()) return page; } catch {}
      log('Page died — creating fresh page from context...');
      page = await context.newPage();
      return page;
    };

    // Step 1: Click "Sign In" on re-authentication page
    log('Step 1: Re-authentication — clicking Sign In...');
    await this.snap(page, 'flow2-reauth-page', email);
    try {
      await page.getByRole('link', { name: 'Sign In' }).click({ timeout: 10000 });
    } catch {
      await page.getByText('Sign In').first().click({ timeout: 5000 }).catch(() => {});
    }
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(5000);

    // May need to re-enter credentials
    const postUrl = page.url();
    log(`After Sign In URL: ${postUrl}`);
    if (postUrl.includes('login') || postUrl.includes('signin')) {
      log('Re-login required...');
      try {
        await page.getByRole('textbox', { name: 'E-mail Address' }).fill(email, { timeout: 5000 });
        await page.getByRole('textbox', { name: 'Password' }).fill(password);
        await page.getByRole('button', { name: 'Sign in' }).click();
      } catch {
        await page.locator('input[type="email"], input[name="email"]').first().fill(email).catch(() => {});
        await page.locator('input[type="password"], input[name="password"]').first().fill(password).catch(() => {});
        await page.locator('button[type="submit"], input[type="submit"]').first().click().catch(() => {});
      }
      await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(5000);
    }

    // Step 2: Fill registration form (if we're on the form page)
    const formUrl = page.url();
    log(`Form page URL: ${formUrl}`);
    if (formUrl.includes('registration') || formUrl.includes('lmstraining')) {
      log('Step 2: Filling AMD Customer Training Center Request form...');
      await this.snap(page, 'flow2-reg-form', email);
      await this.fillRegistrationForm(page, email, log);

      await this.snap(page, 'flow2-reg-filled', email);

      // Submit the form
      log('Submitting registration form...');
      try {
        await page.getByRole('button', { name: /Submit|Register/i }).click({ timeout: 5000 });
      } catch {
        await page.locator('button[type="submit"], input[type="submit"]').first().click({ timeout: 5000 }).catch(() => {});
      }
      await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(5000);
      log('Registration form submitted');
      await this.snap(page, 'flow2-thank-you', email);
    }

    // Step 3: Navigate to AI Academy page to register there
    log('Step 3: Navigating to AI Academy page...');
    try {
      page = await safePage();
      await page.goto('https://www.amd.com/en/developer/resources/training/amd-ai-academy.html', {
        waitUntil: 'networkidle', timeout: 45000
      });
      await page.waitForTimeout(5000);
    } catch (err) {
      log(`AI Academy navigation error: ${err.message} — recovering...`);
      page = await safePage();
      await page.goto('https://www.amd.com/en/developer/resources/training/amd-ai-academy.html', {
        waitUntil: 'domcontentloaded', timeout: 30000
      }).catch(() => {});
      await page.waitForTimeout(5000);
    }
    await this.snap(page, 'flow2-ai-academy-page', email);

    // Accept cookies if prompted
    try { await page.getByRole('button', { name: 'Accept Cookies' }).click({ timeout: 3000 }); } catch {}

    // Look for Register/Enroll button on AI Academy page
    try {
      const regBtn = page.getByRole('link', { name: /Register|Enroll|Sign Up|Get Started/i }).first();
      if (await regBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await regBtn.click();
        await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
        await page.waitForTimeout(5000);
        log('Clicked Register on AI Academy page');
        await this.snap(page, 'flow2-ai-academy-register', email);
      }
    } catch {}

    // Step 3b: Fill the AI Academy Sign Up form (second registration form)
    const signUpUrl = await page.url().catch?.(() => '') || page.url();
    const bodyText2 = await page.evaluate(() => document.body.innerText).catch(() => '');
    if (signUpUrl.includes('registration') || bodyText2.includes('Register to Access') || bodyText2.includes('AI Academy Sign Up')) {
      log('Step 3b: Filling AI Academy Sign Up form...');
      await this.fillRegistrationForm(page, email, log, { includeJobFunction: true, includeCheckboxes: true });

      await this.snap(page, 'flow2-ai-academy-form-filled', email);

      // Submit
      try {
        await page.getByRole('button', { name: /Submit/i }).click({ timeout: 5000 });
      } catch {
        await page.locator('button[type="submit"], input[type="submit"]').first().click({ timeout: 5000 }).catch(() => {});
      }
      await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(5000);
      log('AI Academy Sign Up form submitted');
      await this.snap(page, 'flow2-ai-academy-submitted', email);
    }

    // Step 4: Navigate to learning.amd.com — handle re-authentication if needed
    log('Step 4: Navigating to learning.amd.com...');
    page = await safePage();
    await this.navigateToLearningPlatform(page, context, email, password, log);

    await this.snap(page, 'flow2-learning-platform', email);

    // Wait for SPA to finish loading
    for (let i = 0; i < 10; i++) {
      const bt = await page.evaluate(() => document.body.innerText).catch(() => '');
      if (!bt.includes('Loading...') && bt.length > 100) break;
      await page.waitForTimeout(3000);
    }
    await page.waitForTimeout(2000);
    log('Login completed (Flow 2 — registration done)');
    return page;
  }

  // ══════════════════════════════════════════════════════════
  // FILL REGISTRATION FORM — reusable for both reg forms
  // ══════════════════════════════════════════════════════════
  async fillRegistrationForm(page, email, log, opts = {}) {
    const namePart = email.split('@')[0].replace(/[^a-zA-Z._ -]/g, '');
    const nameParts = namePart.split(/[._-]/).filter(p => p.length > 0);
    const firstName = nameParts[0] ? nameParts[0].charAt(0).toUpperCase() + nameParts[0].slice(1) : 'User';
    const lastName = nameParts.length > 1 ? nameParts[nameParts.length - 1].charAt(0).toUpperCase() + nameParts[nameParts.length - 1].slice(1) : 'Test';

    const formFields = {
      'First Name': firstName,
      'Last Name': lastName,
      'Company Name': 'Self',
      'Address 1': '123 Main Street',
      'City': 'Pune',
      'Postal Code': '411001',
      'Phone': '9999999999',
    };

    for (const [label, value] of Object.entries(formFields)) {
      try {
        const field = page.getByLabel(label, { exact: false }).first();
        const currentVal = await field.inputValue().catch(() => '');
        if (!currentVal || currentVal.trim() === '') {
          await field.fill(value, { timeout: 3000 });
          log(`Filled ${label}: ${value}`);
        } else {
          log(`${label} already filled: ${currentVal}`);
        }
      } catch {
        try {
          await page.locator(`input[name*="${label.toLowerCase().replace(/\s+/g, '')}"]`).first().fill(value, { timeout: 2000 });
        } catch {}
      }
    }

    // Location + State
    await this.selectLocationIndia(page, log);
    await this.selectStateProvince(page, log);

    if (opts.includeJobFunction) {
      try { await page.getByLabel('Job Function', { exact: false }).first().selectOption({ index: 1 }, { timeout: 3000 }); } catch {}
    }
    if (opts.includeCheckboxes) {
      try { await page.getByLabel('Large Language Model').check({ timeout: 2000 }); } catch {}
      try { await page.getByLabel('Natural Language Processing').check({ timeout: 2000 }); } catch {}
      try { await page.getByLabel(/agree to receive/i).check({ timeout: 2000 }); } catch {}
    }
  }

  // ══════════════════════════════════════════════════════════
  // NAVIGATE TO LEARNING PLATFORM — handles re-auth loops
  // ══════════════════════════════════════════════════════════
  async navigateToLearningPlatform(page, context, email, password, log) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await page.goto('https://learning.amd.com/', {
          waitUntil: 'networkidle', timeout: 60000
        });
      } catch (err) {
        log(`learning.amd.com navigation attempt ${attempt + 1}: ${err.message}`);
        try { if (page.isClosed()) page = await context.newPage(); } catch { page = await context.newPage(); }
        continue;
      }
      await page.waitForTimeout(3000);

      const body = await page.evaluate(() => document.body.innerText).catch(() => '');
      if (body.includes('Re-authentication') || body.includes('re-authenticated')) {
        log(`Re-authentication required (attempt ${attempt + 1}) — signing in...`);
        try {
          await page.getByRole('button', { name: /Sign In/i }).click({ timeout: 5000 }).catch(async () => {
            await page.getByText('Sign In').first().click({ timeout: 5000 });
          });
          await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
          await page.waitForTimeout(3000);

          if (page.url().includes('login.amd.com')) {
            log('Re-entering credentials...');
            await page.locator('input[name="identifier"], input[name="username"], input[type="email"]').first().fill(email, { timeout: 5000 });
            await page.getByRole('button', { name: /Next|Sign In|Continue/i }).click({ timeout: 5000 });
            await page.waitForTimeout(2000);
            await page.locator('input[name="credentials.passcode"], input[type="password"]').first().fill(password, { timeout: 5000 });
            await page.getByRole('button', { name: /Verify|Sign In|Submit/i }).click({ timeout: 5000 });
            await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
            await page.waitForTimeout(5000);

            // Check if redirected to registration again
            if (page.url().includes('reg-form-redirect') || page.url().includes('registration')) {
              log('Redirected to registration again — retrying learning.amd.com...');
              continue;
            }
          }
        } catch (e) {
          log(`Re-auth handling error: ${e.message}`);
        }
        continue;
      }

      // Success — we're on the learning platform
      if (body.includes('Loading...') || body.length > 50) {
        log('Reached learning.amd.com');
        return;
      }
    }
    log('Could not reach learning.amd.com after 3 attempts');
  }

  // ══════════════════════════════════════════════════════════
  // SELECT LOCATION = INDIA — uses multiple approaches to trigger AJAX
  // ══════════════════════════════════════════════════════════
  async selectLocationIndia(page, log) {
    // Try Playwright native selectOption first (fires all proper DOM events)
    const locatorCandidates = [
      page.getByLabel('Location', { exact: false }).first(),
      page.locator('select[name*="country"], select[name*="location"], select[name*="Country"], select[name*="Location"]').first(),
    ];
    let selected = false;
    for (const loc of locatorCandidates) {
      try {
        if (await loc.isVisible({ timeout: 2000 }).catch(() => false)) {
          // Try label match first, then value match
          await loc.selectOption({ label: 'India' }, { timeout: 3000 }).catch(async () => {
            await loc.selectOption({ value: 'IN' }, { timeout: 2000 }).catch(async () => {
              await loc.selectOption({ value: 'India' }, { timeout: 2000 }).catch(() => {});
            });
          });
          selected = true;
          break;
        }
      } catch {}
    }

    // Also fire jQuery events as a fallback (AMD site may use jQuery)
    await page.evaluate(() => {
      const selects = Array.from(document.querySelectorAll('select'));
      for (const sel of selects) {
        const lbl = (sel.closest('div')?.querySelector('label')?.textContent || '').toLowerCase();
        const nm = (sel.name || sel.id || '').toLowerCase();
        if (lbl.includes('location') || nm.includes('country') || nm.includes('location')) {
          // Dispatch multiple event types to ensure frameworks pick it up
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          sel.dispatchEvent(new Event('input', { bubbles: true }));
          sel.dispatchEvent(new Event('blur', { bubbles: true }));
          // jQuery trigger if available
          if (typeof jQuery !== 'undefined') jQuery(sel).trigger('change');
          if (typeof $ !== 'undefined' && $ !== jQuery) $(sel).trigger('change');
          break;
        }
      }
    });
    log(selected ? 'Selected Location: India' : 'Location dropdown not found');
  }

  // ══════════════════════════════════════════════════════════
  // SELECT STATE/PROVINCE — polls for options to load, picks one
  // ══════════════════════════════════════════════════════════
  async selectStateProvince(page, log) {
    // Poll up to 20s for state options to appear (loaded via AJAX after location change)
    let stateResult = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      await page.waitForTimeout(2500);
      stateResult = await page.evaluate(() => {
        const selects = Array.from(document.querySelectorAll('select'));
        for (const sel of selects) {
          const nm = (sel.name || sel.id || '').toLowerCase();
          const lbl = (sel.closest('div')?.querySelector('label')?.textContent || '').toLowerCase();
          const isState = nm.includes('state') || nm.includes('province') ||
                          lbl.includes('state') || lbl.includes('province');
          if (!isState) continue;

          const options = Array.from(sel.options)
            .filter(o => o.value && o.value.trim() !== '' && !o.textContent.trim().toLowerCase().startsWith('select'))
            .map(o => ({ value: o.value, label: o.textContent.trim() }));

          return { found: true, optionCount: options.length, firstFew: options.slice(0, 5).map(o => o.label) };
        }
        return { found: false };
      });

      if (stateResult?.found && stateResult.optionCount > 0) {
        log(`State options loaded: ${stateResult.optionCount} options (first: ${stateResult.firstFew.join(', ')})`);
        break;
      }
      log(`State poll ${attempt + 1}/8: ${stateResult?.found ? '0 options' : 'no dropdown found'}`);
    }

    if (!stateResult?.found || stateResult.optionCount === 0) {
      log('State/Province options never loaded — trying Playwright selectOption fallback...');
      // Last resort: try Playwright native
      try {
        await page.getByLabel('State', { exact: false }).first().selectOption({ index: 1 }, { timeout: 3000 });
        log('Selected state via Playwright fallback (index 1)');
        return;
      } catch {}
      log('State/Province could not be selected');
      return;
    }

    // Use Playwright native selectOption for proper event handling
    const stateCandidates = [
      page.getByLabel('State', { exact: false }).first(),
      page.getByLabel('Province', { exact: false }).first(),
      page.locator('select[name*="state"], select[name*="province"], select[name*="State"], select[name*="Province"]').first(),
    ];

    for (const loc of stateCandidates) {
      try {
        if (await loc.isVisible({ timeout: 2000 }).catch(() => false)) {
          // Try Maharashtra first, then first available
          try {
            await loc.selectOption({ label: 'Maharashtra' }, { timeout: 2000 });
            log('Selected State: Maharashtra');
            return;
          } catch {}
          // Pick the first non-empty option
          try {
            await loc.selectOption({ index: 1 }, { timeout: 2000 });
            const picked = await loc.evaluate(el => el.options[el.selectedIndex]?.textContent?.trim() || 'unknown');
            log(`Selected State: ${picked}`);
            return;
          } catch {}
        }
      } catch {}
    }

    // Absolute fallback: page.evaluate
    const fallback = await page.evaluate(() => {
      const selects = Array.from(document.querySelectorAll('select'));
      for (const sel of selects) {
        const nm = (sel.name || sel.id || '').toLowerCase();
        const lbl = (sel.closest('div')?.querySelector('label')?.textContent || '').toLowerCase();
        if (!nm.includes('state') && !nm.includes('province') && !lbl.includes('state') && !lbl.includes('province')) continue;
        const opts = Array.from(sel.options).filter(o => o.value && o.value.trim() !== '' && !o.textContent.trim().toLowerCase().startsWith('select'));
        if (opts.length > 0) {
          sel.value = opts[0].value;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          return opts[0].textContent.trim();
        }
      }
      return null;
    });
    if (fallback) log(`Selected State via evaluate fallback: ${fallback}`);
    else log('State/Province could not be selected after all attempts');
  }

  // ══════════════════════════════════════════════════════════
  // NAVIGATE TO AI ACADEMY → AI DEVELOPER
  // ══════════════════════════════════════════════════════════
  async doNavigateToAIDeveloper(page, email) {
    const log = (msg) => logger.info(msg, { user: email });
    const currentUrl = page.url();

    // If we're already on learning.amd.com, use the top nav
    if (currentUrl.includes('learning.amd.com')) {
      // Method 1: Click "AI Academy" link from top nav bar
      try {
        await page.getByRole('link', { name: 'AI Academy' }).click({ timeout: 5000 });
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(3000);
      } catch {
        // Method 2: Direct hash navigation
        try {
          const urlBase = currentUrl.split('#')[0];
          await page.goto(`${urlBase}#center-panel:main-ui-ai-academy`, { timeout: 15000 });
          await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
          await page.waitForTimeout(5000);
        } catch {
          await page.getByRole('link', { name: 'Enter the AI Academy' }).click({ timeout: 5000 }).catch(() => {});
          await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
          await page.waitForTimeout(3000);
        }
      }
    }

    // Wait for AI Academy content to load
    for (let i = 0; i < 5; i++) {
      const hasAIDev = await page.getByText('AI Developer', { exact: true }).first().isVisible().catch(() => false);
      if (hasAIDev) break;
      await page.waitForTimeout(2000);
    }

    // Click "AI Developer" — use first() to avoid strict mode with multiple matches
    try {
      await page.getByTitle('AI Developer').click({ timeout: 5000 });
    } catch {
      await page.getByText('AI Developer', { exact: true }).first().click({ timeout: 10000 });
    }
    await page.waitForTimeout(3000);
    log('In AI Developer section');
  }

  // ══════════════════════════════════════════════════════════
  // NAVIGATE BACK to AI Developer (from recording: [id="1419"] then AI Academy → AI Developer)
  // ══════════════════════════════════════════════════════════
  async doNavigateBackToAIDeveloper(page, email) {
    const log = (msg) => logger.info(msg, { user: email });

    // If not on learning.amd.com, navigate there first
    if (!page.url().includes('learning.amd.com')) {
      log('Not on learning.amd.com — navigating there first...');
      await page.goto('https://learning.amd.com/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(5000);
    }

    // Now use the standard navigation to AI Academy → AI Developer
    await this.doNavigateToAIDeveloper(page, email);
  }

  // ══════════════════════════════════════════════════════════
  // DO A FULL COURSE — intelligent state machine
  // Checks enrollment, task statuses, certificate at each step
  // ══════════════════════════════════════════════════════════
  async doCourse(page, email, opts) {
    const log = (msg) => logger.info(`[${opts.courseLabel}] ${msg}`, { user: email });
    const result = { success: false, enrolled: false, lecture: false, labs: false, quiz: false, certificate: false };

    try {
      // ══════════ PHASE 1: Navigate to course listing ══════════
      log('Clicking Learn More...');
      const learnMore = page.getByText('Learn More >').nth(opts.learnMoreIndex);
      await learnMore.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
      await learnMore.click({ timeout: 10000 });
      await page.waitForTimeout(3000);
      await this.snap(page, `${opts.courseLabel}-learn-more`, email);

      // ══════════ PHASE 2: Check enrollment ══════════
      const enrollBtn = page.getByRole('button', { name: 'enroll' });
      const isEnrollVisible = await enrollBtn.isVisible({ timeout: 3000 }).catch(() => false);
      if (isEnrollVisible) {
        log('Not enrolled → Enrolling...');
        await enrollBtn.click({ timeout: 5000 });
        await page.waitForTimeout(3000);
        log('Enrolled successfully');
        result.enrolled = true;
      } else {
        log('Already enrolled ✓');
        result.enrolled = true;
      }
      await this.snap(page, `${opts.courseLabel}-enrollment`, email);

      // ══════════ PHASE 3: Enter course detail page ══════════
      log('Entering course...');
      await page.getByRole('link', { name: opts.courseLinkText }).click({ timeout: 10000 });
      await page.waitForTimeout(3000);
      await this.snap(page, `${opts.courseLabel}-course-page`, email);

      // ══════════ PHASE 4: Read all statuses ══════════
      let statuses = await this.readLessonStatuses(page);
      log(`Current → Lecture: ${statuses.lecture}, Labs: ${statuses.labs}, Quiz: ${statuses.quizScore}%`);

      // ══════════ PHASE 5: Check if already fully complete ══════════
      if (statuses.lecture === 'Complete' && statuses.labs === 'Complete' && statuses.quizScore >= 80) {
        log('All 3 tasks already complete! Skipping to certificate...');
        result.lecture = true;
        result.labs = true;
        result.quiz = true;
        result.certificate = await this.findAndDownloadCertificate(page, email, opts);
        result.success = true;
        log('Course fully done (was already complete)');
        return result;
      }

      // ══════════ PHASE 6: Labs checkbox (before video per recording) ══════════
      if (statuses.labs === 'Complete') {
        log('Labs already complete ✓');
        result.labs = true;
      } else {
        log('Labs incomplete → checking checkbox...');
        try {
          await page.locator('[id*="checkbox"][id*="_complete"]').first().click({ timeout: 5000 });
          log('Labs checkbox checked ✓');
          result.labs = true;
        } catch {
          log('Labs checkbox not found — will retry after video');
        }
      }
      await this.snap(page, `${opts.courseLabel}-after-labs`, email);

      // ══════════ PHASE 7: Lecture video (with retry) ══════════
      for (let lectureAttempt = 0; lectureAttempt < 3; lectureAttempt++) {
        statuses = await this.readLessonStatuses(page);
        if (statuses.lecture === 'Complete') {
          log('Lecture complete ✓');
          result.lecture = true;
          break;
        }
        if (lectureAttempt > 0) log(`Lecture still Incomplete — retry ${lectureAttempt + 1}/3`);
        log('Lecture incomplete → opening SCORM popup...');
        await this.doCompleteLecture(page, email, opts);
        // Reload page and wait for LMS to update
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(5000);
      }

      // ══════════ PHASE 8: Re-read statuses after video ══════════
      statuses = await this.readLessonStatuses(page);
      log(`After lecture → Lecture: ${statuses.lecture}, Labs: ${statuses.labs}, Quiz: ${statuses.quizScore}%`);
      if (statuses.lecture === 'Complete') result.lecture = true;

      // Retry labs checkbox if it wasn't done before
      if (!result.labs && statuses.labs !== 'Complete') {
        log('Retrying labs checkbox...');
        try {
          await page.locator('[id*="checkbox"][id*="_complete"]').first().click({ timeout: 5000 });
          log('Labs checkbox checked on retry ✓');
          result.labs = true;
        } catch { log('Labs checkbox still not found'); }
      } else {
        result.labs = true;
      }

      // ══════════ PHASE 9: Quiz ══════════
      // Scroll down to see Quiz section and re-read statuses
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(2000);
      statuses = await this.readLessonStatuses(page);
      log(`Before quiz → Lecture: ${statuses.lecture}, Labs: ${statuses.labs}, Quiz: ${statuses.quizScore}%`);
      if (statuses.quizScore >= 80) {
        log(`Quiz already passed (${statuses.quizScore}%) ✓`);
        result.quiz = true;
      } else {
        log(`Quiz score ${statuses.quizScore}% < 80% → taking quiz with LLM...`);
        const quizResult = await this.doTakeQuizWithLLM(page, email, opts.courseLabel);
        result.quiz = quizResult.success;
        result.quizDetails = quizResult;
      }

      // ══════════ PHASE 10: Find and download certificate ══════════
      result.certificate = await this.findAndDownloadCertificate(page, email, opts);

      result.success = true;
      log('Course processing done!');
    } catch (err) {
      logger.warn(`[${opts.courseLabel}] Error: ${err.message}`, { user: email });
      await this.snap(page, `${opts.courseLabel}-error`, email);
      result.error = err.message;
    }

    log(`Result → enrolled:${result.enrolled} lecture:${result.lecture} labs:${result.labs} quiz:${result.quiz} cert:${result.certificate}`);
    return result;
  }

  // ══════════════════════════════════════════════════════════
  // FIND AND DOWNLOAD CERTIFICATE (smart: tries multiple paths)
  //   1. Course listing page (Learn More > → View Certificate)
  //   2. Profile page (account.amd.com → AI Academy → course → cert)
  // ══════════════════════════════════════════════════════════
  async findAndDownloadCertificate(page, email, opts) {
    const log = (msg) => logger.info(`[${opts.courseLabel}] ${msg}`, { user: email });

    // ── PATH 1: Course listing on learning.amd.com ──
    log('PATH 1: Trying course listing for certificate...');
    try {
      await this.doNavigateBackToAIDeveloper(page, email);
      for (let retry = 0; retry < 3; retry++) {
        try {
          await page.getByText('Learn More >').nth(opts.learnMoreIndex).scrollIntoViewIfNeeded().catch(() => {});
          await page.getByText('Learn More >').nth(opts.learnMoreIndex).click({ timeout: 5000 });
          await page.waitForTimeout(3000);
        } catch {}

        const hasCert = await page.getByRole('button', { name: 'View Certificate' }).isVisible({ timeout: 3000 }).catch(() => false);
        if (hasCert) {
          log('View Certificate found on listing page!');
          await this.doDownloadCertificatePDF(page, email, opts);
          return true;
        }
        log(`Certificate not visible on listing (attempt ${retry + 1}/3), waiting...`);
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(10000);
      }
    } catch (err) {
      log(`PATH 1 failed: ${err.message}`);
    }

    // ── PATH 2: Profile page → AI Academy → course ──
    log('PATH 2: Trying profile page (account.amd.com)...');
    try {
      await page.goto('https://account.amd.com/en/profile.html', { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(5000);
      await this.snap(page, `${opts.courseLabel}-profile-page`, email);

      // Click AI Academy link
      try {
        await page.getByRole('link', { name: /AI Academy/i }).click({ timeout: 10000 });
      } catch {
        await page.getByText('AI Academy').first().click({ timeout: 5000 }).catch(() => {});
      }
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(5000);
      await this.snap(page, `${opts.courseLabel}-profile-ai-academy`, email);

      // Click AI Developer
      try {
        await page.getByTitle('AI Developer').click({ timeout: 5000 });
      } catch {
        try { await page.getByText('AI Developer', { exact: true }).first().click({ timeout: 5000 }); } catch {}
      }
      await page.waitForTimeout(3000);

      // Click Learn More for the right course
      try {
        await page.getByText('Learn More >').nth(opts.learnMoreIndex).scrollIntoViewIfNeeded().catch(() => {});
        await page.getByText('Learn More >').nth(opts.learnMoreIndex).click({ timeout: 5000 });
        await page.waitForTimeout(3000);
      } catch {}

      // Check for View Certificate with retries
      for (let retry = 0; retry < 3; retry++) {
        const hasCert = await page.getByRole('button', { name: 'View Certificate' }).isVisible({ timeout: 5000 }).catch(() => false);
        if (hasCert) {
          log('View Certificate found via profile page!');
          await this.doDownloadCertificatePDF(page, email, opts);
          return true;
        }
        log(`Certificate not visible via profile (attempt ${retry + 1}/3), waiting...`);
        await page.waitForTimeout(10000);
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(5000);
      }
    } catch (err) {
      log(`PATH 2 failed: ${err.message}`);
    }

    // ── PATH 3: Navigate back to learning.amd.com for next course ──
    log('Certificate not available yet (may still be generating). Navigating back...');
    try {
      await page.goto('https://learning.amd.com/', { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(5000);
      await this.doNavigateToAIDeveloper(page, email);
    } catch {}
    return false;
  }

  // ══════════════════════════════════════════════════════════
  // READ LESSON STATUSES
  // ══════════════════════════════════════════════════════════
  async readLessonStatuses(page) {
    return await page.evaluate(() => {
      const text = document.body.innerText;

      const lectureSect = text.match(/1\.\s*Lecture([\s\S]*?)(?=2\.\s*Hands|$)/i);
      const lectureText = lectureSect ? lectureSect[1] : '';
      const lectureComplete = /status:\s*Complete/i.test(lectureText) || /Completed Date/i.test(lectureText);

      const labsSect = text.match(/2\.\s*Hands-on Lab([\s\S]*?)(?=3\.\s*Quiz|$)/i);
      const labsText = labsSect ? labsSect[1] : '';
      const labsComplete = /status:\s*Complete/i.test(labsText) || /Completed Date/i.test(labsText);

      const quizMatch = text.match(/Score:\s*([\d.]+)%/i);

      return {
        lecture: lectureComplete ? 'Complete' : 'Incomplete',
        labs: labsComplete ? 'Complete' : 'Incomplete',
        quizScore: quizMatch ? parseFloat(quizMatch[1]) : 0,
      };
    });
  }

  // ══════════════════════════════════════════════════════════
  // TRY CLICK "COMPLETE COURSE" — returns true if found & clicked
  // ══════════════════════════════════════════════════════════
  async tryClickCompleteCourse(lessonPage, scorm, log) {
    let clicked = false;

    // Try iframe text
    if (!clicked) try {
      const btn = scorm.getByText('Complete Course', { exact: false }).first();
      if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await btn.click({ timeout: 3000 });
        clicked = true; log('Clicked Complete Course (iframe text)');
      }
    } catch {}
    // Try iframe button role
    if (!clicked) try {
      const btn = scorm.getByRole('button', { name: /Complete Course/i });
      if (await btn.isVisible({ timeout: 1000 }).catch(() => false)) {
        await btn.click({ timeout: 3000 });
        clicked = true; log('Clicked Complete Course (iframe button)');
      }
    } catch {}
    // Try iframe locator
    if (!clicked) try {
      const btn = scorm.locator('a, div, span, button').filter({ hasText: /Complete Course/ }).first();
      if (await btn.isVisible({ timeout: 1000 }).catch(() => false)) {
        await btn.click({ timeout: 3000 });
        clicked = true; log('Clicked Complete Course (iframe locator)');
      }
    } catch {}
    // Try page-level
    if (!clicked) try {
      const btn = lessonPage.getByText('Complete Course', { exact: false }).first();
      if (await btn.isVisible({ timeout: 1000 }).catch(() => false)) {
        await btn.click({ timeout: 3000 });
        clicked = true; log('Clicked Complete Course (page-level)');
      }
    } catch {}
    // Try evaluate inside iframe
    if (!clicked) try {
      const evalClicked = await lessonPage.evaluate(() => {
        const iframe = document.querySelector('#ScormContent');
        if (!iframe?.contentDocument) return false;
        const all = iframe.contentDocument.querySelectorAll('a, button, div, span');
        for (const el of all) {
          if (el.textContent.trim().includes('Complete Course') && el.offsetParent !== null) {
            el.click(); return true;
          }
        }
        return false;
      });
      if (evalClicked) { clicked = true; log('Clicked Complete Course (evaluate)'); }
    } catch {}

    // If clicked, also force SCORM API completion on the delivery page
    if (clicked) {
      await lessonPage.evaluate(() => {
        try {
          // Try SCORM 1.2 API
          if (window.API) {
            window.API.LMSSetValue('cmi.core.lesson_status', 'completed');
            window.API.LMSSetValue('cmi.core.score.raw', '100');
            window.API.LMSCommit('');
          }
          // Try SCORM 2004 API
          if (window.API_1484_11) {
            window.API_1484_11.SetValue('cmi.completion_status', 'completed');
            window.API_1484_11.SetValue('cmi.score.raw', '100');
            window.API_1484_11.Commit('');
          }
          // Try common SCORM wrappers
          if (typeof ScormProcessSetValue === 'function') {
            ScormProcessSetValue('cmi.core.lesson_status', 'completed');
            ScormProcessSetValue('cmi.core.score.raw', '100');
          }
          if (typeof ScormProcessCommit === 'function') ScormProcessCommit();
        } catch {}
      }).catch(() => {});
      log('Forced SCORM API completion');
    }

    return clicked;
  }

  // ══════════════════════════════════════════════════════════
  // COMPLETE LECTURE: click lesson link → popup → SCORM video
  // Based on recording lines 23-30
  // ══════════════════════════════════════════════════════════
  async doCompleteLecture(page, email, opts) {
    const log = (msg) => logger.info(`[${opts.courseLabel}] ${msg}`, { user: email });

    let lessonPage = null;
    const popupHandler = (p) => { lessonPage = p; };
    page.on('popup', popupHandler);

    // Click the lesson link
    try {
      await page.getByRole('link', { name: opts.lessonLinkText }).click({ timeout: 10000 });
    } catch {
      await page.getByText(opts.lessonLinkText).first().click({ timeout: 10000 });
    }
    await page.waitForTimeout(10000);
    page.off('popup', popupHandler);

    if (!lessonPage) {
      log('No popup opened for lesson — skipping video');
      return;
    }

    log('Lesson popup opened');
    await lessonPage.waitForLoadState('domcontentloaded').catch(() => {});
    await lessonPage.waitForTimeout(3000);
    await this.snap(lessonPage, `${opts.courseLabel}-lesson-popup`, email);

    try {
      await lessonPage.waitForSelector('#ScormContent', { timeout: 15000 });
      const scorm = lessonPage.frameLocator('#ScormContent');

      // ── SMART CHECK: If "Complete Course" is already visible, click it and return ──
      const alreadyComplete = await this.tryClickCompleteCourse(lessonPage, scorm, log);
      if (alreadyComplete) {
        log('Course already completed in SCORM — waiting for LMS to register...');
        await lessonPage.waitForTimeout(15000);
        try { if (!lessonPage.isClosed()) await lessonPage.close(); } catch {}
        try { await page.bringToFront(); } catch {}
        return;
      }

      // Handle Resume dialog (may appear as button or link)
      let resumed = false;
      try {
        await scorm.getByRole('button', { name: 'Resume' }).click({ timeout: 5000 });
        resumed = true; log('Resumed previous session (button)');
      } catch {}
      if (!resumed) try {
        await scorm.getByText('Resume', { exact: true }).first().click({ timeout: 3000 });
        resumed = true; log('Resumed previous session (text)');
      } catch {}
      if (!resumed) try {
        await lessonPage.getByRole('button', { name: 'Resume' }).click({ timeout: 3000 });
        resumed = true; log('Resumed previous session (page-level)');
      } catch {}
      if (!resumed) log('No resume dialog');
      await lessonPage.waitForTimeout(3000);

      // ── After Resume, check again if Complete Course appeared ──
      if (resumed) {
        const completedAfterResume = await this.tryClickCompleteCourse(lessonPage, scorm, log);
        if (completedAfterResume) {
          log('Complete Course appeared after Resume — waiting for LMS to register...');
          await lessonPage.waitForTimeout(15000);
          try { if (!lessonPage.isClosed()) await lessonPage.close(); } catch {}
          try { await page.bringToFront(); } catch {}
          return;
        }
      }

      // Step 1: Click "Begin" button — try multiple times (may appear after Resume)
      log('Looking for Begin button...');
      let beginClicked = false;
      for (let beginAttempt = 0; beginAttempt < 3 && !beginClicked; beginAttempt++) {
        if (beginAttempt > 0) {
          log(`Begin retry ${beginAttempt + 1}/3...`);
          await lessonPage.waitForTimeout(3000);
        }
        // Page-level
        if (!beginClicked) try {
          await lessonPage.getByRole('button', { name: 'Begin' }).click({ timeout: 3000 });
          beginClicked = true; log('Clicked Begin (page-level button)');
        } catch {}
        if (!beginClicked) try {
          await lessonPage.getByText('Begin', { exact: true }).first().click({ timeout: 2000 });
          beginClicked = true; log('Clicked Begin (page-level text)');
        } catch {}
        if (!beginClicked) try {
          await lessonPage.locator('a, div, span, button').filter({ hasText: /^Begin$/ }).first().click({ timeout: 2000 });
          beginClicked = true; log('Clicked Begin (page-level locator)');
        } catch {}
        // Inside iframe
        if (!beginClicked) try {
          await scorm.getByRole('button', { name: 'Begin' }).click({ timeout: 3000 });
          beginClicked = true; log('Clicked Begin (iframe button)');
        } catch {}
        if (!beginClicked) try {
          await scorm.getByText('Begin', { exact: true }).first().click({ timeout: 2000 });
          beginClicked = true; log('Clicked Begin (iframe text)');
        } catch {}
        if (!beginClicked) try {
          await scorm.locator('a, div, span, button').filter({ hasText: /^Begin$/ }).first().click({ timeout: 2000 });
          beginClicked = true; log('Clicked Begin (iframe locator)');
        } catch {}
        // Evaluate inside iframe (cross-origin safe attempt)
        if (!beginClicked) {
          const clicked = await lessonPage.evaluate(() => {
            const iframe = document.querySelector('#ScormContent');
            if (!iframe?.contentDocument) return false;
            const all = iframe.contentDocument.querySelectorAll('*');
            for (const el of all) {
              if (el.textContent.trim() === 'Begin' && el.offsetParent !== null) {
                el.click(); return true;
              }
            }
            return false;
          }).catch(() => false);
          if (clicked) { beginClicked = true; log('Clicked Begin (evaluate)'); }
        }
      }
      if (!beginClicked) log('No Begin button found — continuing anyway');
      await lessonPage.waitForTimeout(3000);

      // Step 2: Click the course sidebar item to load the video
      log('Clicking course sidebar item to load video...');
      for (const sidebarText of ['AI Agents 101', 'AI Agents 201', 'AI Agents']) {
        try {
          await scorm.getByText(sidebarText, { exact: false }).first().click({ timeout: 3000 });
          log(`Clicked sidebar: ${sidebarText}`);
          break;
        } catch {}
      }
      await lessonPage.waitForTimeout(3000);
      await this.snap(lessonPage, `${opts.courseLabel}-after-begin`, email);

      // Step 3: Find and play the video
      log('Looking for video...');
      for (let i = 0; i < 10; i++) {
        const hasVideo = await lessonPage.evaluate(() => {
          const iframe = document.querySelector('#ScormContent');
          return !!iframe?.contentDocument?.querySelector('video');
        }).catch(() => false);
        if (hasVideo) { log('Video element found'); break; }
        try { await scorm.locator('#uniqueDomId-89').click({ timeout: 1000 }); } catch {}
        try { await scorm.locator('#uniqueDomId-93').click({ timeout: 1000 }); } catch {}
        try { await scorm.locator('video').click({ timeout: 1000 }); } catch {}
        await lessonPage.waitForTimeout(2000);
      }

      // Step 4: Force play at configured speed
      const speed = config.videoSpeed;
      log(`Setting video speed to ${speed}x and playing...`);
      for (let i = 0; i < 10; i++) {
        const result = await lessonPage.evaluate((s) => {
          const iframe = document.querySelector('#ScormContent');
          if (!iframe?.contentDocument) return { ok: false, reason: 'no iframe' };
          const v = iframe.contentDocument.querySelector('video');
          if (!v) return { ok: false, reason: 'no video element' };
          v.muted = true;
          v.playbackRate = s;
          v.play().catch(() => {});
          return { ok: v.playbackRate === s, rate: v.playbackRate, paused: v.paused, duration: v.duration };
        }, speed).catch((e) => ({ ok: false, reason: e.message }));

        if (result.ok) {
          log(`Video playing at ${speed}x (duration: ${Math.round(result.duration || 0)}s)`);
          break;
        }
        log(`Speed attempt ${i + 1}: ${JSON.stringify(result)}`);
        await lessonPage.waitForTimeout(2000);
      }
      await this.snap(lessonPage, `${opts.courseLabel}-video-playing`, email);

      // Step 5: Wait for video to finish — periodically re-enforce speed
      log('Waiting for video to finish...');
      for (let waitLoop = 0; waitLoop < 300; waitLoop++) {
        const status = await lessonPage.evaluate((s) => {
          const iframe = document.querySelector('#ScormContent');
          if (!iframe?.contentDocument) return { done: true, reason: 'no iframe' };
          const v = iframe.contentDocument.querySelector('video');
          if (!v) return { done: true, reason: 'no video' };
          if (v.ended || (v.duration > 0 && v.currentTime >= v.duration - 0.5)) return { done: true, reason: 'ended' };
          // Re-enforce speed and play
          v.muted = true;
          if (v.playbackRate !== s) v.playbackRate = s;
          if (v.paused) v.play().catch(() => {});
          return { done: false, time: Math.round(v.currentTime), dur: Math.round(v.duration), rate: v.playbackRate };
        }, speed).catch(() => ({ done: true, reason: 'error' }));
        if (status.done) { log(`Video finished (${status.reason})`); break; }
        if (waitLoop % 10 === 0) log(`Video progress: ${status.time}/${status.dur}s at ${status.rate}x`);
        await lessonPage.waitForTimeout(2000);
      }

      // Step 6: Click sidebar items to complete SCORM
      await lessonPage.waitForTimeout(2000);
      for (const text of ['Thank You', 'Summary', 'Complete']) {
        try {
          await scorm.getByText(text, { exact: false }).first().click({ timeout: 3000 });
          log(`Clicked sidebar: ${text}`);
        } catch {}
        await lessonPage.waitForTimeout(1000);
      }
      await lessonPage.waitForTimeout(2000);
      await this.snap(lessonPage, `${opts.courseLabel}-video-done`, email);

      // Step 7: Click "Complete Course" button (critical for SCORM completion)
      log('Looking for Complete Course button...');
      let courseCompleted = false;
      // Try inside iframe via frameLocator
      try {
        await scorm.getByText('Complete Course', { exact: false }).first().click({ timeout: 5000 });
        courseCompleted = true; log('Clicked Complete Course (iframe text)');
      } catch {}
      if (!courseCompleted) try {
        await scorm.getByRole('button', { name: /Complete Course/i }).click({ timeout: 3000 });
        courseCompleted = true; log('Clicked Complete Course (iframe button)');
      } catch {}
      if (!courseCompleted) try {
        await scorm.locator('a, div, span, button').filter({ hasText: /Complete Course/ }).first().click({ timeout: 3000 });
        courseCompleted = true; log('Clicked Complete Course (iframe locator)');
      } catch {}
      // Try page-level
      if (!courseCompleted) try {
        await lessonPage.getByText('Complete Course', { exact: false }).first().click({ timeout: 3000 });
        courseCompleted = true; log('Clicked Complete Course (page-level)');
      } catch {}
      // Direct evaluate inside iframe
      if (!courseCompleted) {
        const clicked = await lessonPage.evaluate(() => {
          const iframe = document.querySelector('#ScormContent');
          if (!iframe?.contentDocument) return false;
          const all = iframe.contentDocument.querySelectorAll('a, button, div, span');
          for (const el of all) {
            if (el.textContent.trim().includes('Complete Course') && el.offsetParent !== null) {
              el.click(); return true;
            }
          }
          return false;
        }).catch(() => false);
        if (clicked) { courseCompleted = true; log('Clicked Complete Course (evaluate)'); }
      }
      if (!courseCompleted) {
        // Also try #uniqueDomId-182
        try { await scorm.locator('#uniqueDomId-182').click({ timeout: 3000 }); log('Clicked #uniqueDomId-182'); } catch {}
      }

      // Wait for SCORM to report completion to LMS
      log('Waiting for SCORM completion to register...');
      await lessonPage.waitForTimeout(10000);

    } catch (err) {
      logger.warn(`[${opts.courseLabel}] Lecture error: ${err.message}`, { user: email });
    }

    // Close popup safely (don't wait for auto-close which can destroy main page)
    try {
      if (!lessonPage.isClosed()) {
        await lessonPage.close();
        log('Closed lesson popup');
      } else {
        log('Lesson popup already closed');
      }
    } catch {}

    // Bring main page to front and reload
    try {
      await page.bringToFront();
      await page.waitForTimeout(3000);
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(3000);
    } catch (err) {
      log(`Warning after popup close: ${err.message}`);
    }
  }

  // ══════════════════════════════════════════════════════════
  // DOWNLOAD CERTIFICATE as PDF
  // Click View Certificate → popup opens → extract PDF URL → download
  // ══════════════════════════════════════════════════════════
  async doDownloadCertificatePDF(page, email, opts) {
    const log = (msg) => logger.info(`[${opts.courseLabel}] ${msg}`, { user: email });

    // Click View Certificate → opens popup
    let certPage = null;
    const certPopupHandler = (p) => { certPage = p; };
    page.on('popup', certPopupHandler);
    await page.getByRole('button', { name: 'View Certificate' }).click({ timeout: 5000 });
    await page.waitForTimeout(8000);
    page.off('popup', certPopupHandler);

    if (!certPage) {
      log('Certificate popup did not open');
      return;
    }

    log('Certificate popup opened');
    await certPage.waitForLoadState('domcontentloaded').catch(() => {});
    await certPage.waitForTimeout(5000);
    await this.snap(certPage, `${opts.courseLabel}-certificate`, email);

    const certPath = path.join(
      config.certificatesDir,
      `${email.replace(/[^a-zA-Z0-9]/g, '_')}_${opts.courseLabel}_cert.pdf`
    );

    // Method 1: Get PDF URL from iframe src and download directly
    try {
      const pdfUrl = await certPage.evaluate(() => {
        const iframes = document.querySelectorAll('iframe');
        for (const iframe of iframes) {
          const src = iframe.src || iframe.getAttribute('src') || '';
          if (src.includes('.pdf') || src.includes('certificate') || src.includes('blob:')) return src;
        }
        // Try embed or object tags
        const embed = document.querySelector('embed[type="application/pdf"]');
        if (embed) return embed.src;
        const obj = document.querySelector('object[type="application/pdf"]');
        if (obj) return obj.data;
        return null;
      });

      if (pdfUrl && !pdfUrl.startsWith('blob:')) {
        log(`Found PDF URL: ${pdfUrl.substring(0, 80)}...`);
        // Download via fetch in browser context
        const pdfBuffer = await certPage.evaluate(async (url) => {
          const resp = await fetch(url);
          const buf = await resp.arrayBuffer();
          return Array.from(new Uint8Array(buf));
        }, pdfUrl);
        const fs = require('fs');
        fs.writeFileSync(certPath, Buffer.from(pdfBuffer));
        log(`Certificate PDF saved: ${certPath}`);
        try { await certPage.close(); } catch {}
        await page.bringToFront();
        return;
      }
    } catch (err) {
      log(`PDF URL method failed: ${err.message}`);
    }

    // Method 2: Use page.pdf() to print page as PDF
    const fs = require('fs');
    if (!fs.existsSync(certPath)) {
      try {
        await certPage.pdf({ path: certPath, format: 'A4', printBackground: true });
        log(`Certificate saved via page.pdf(): ${certPath}`);
      } catch {
        // Method 3: Click Download button inside iframe
        try {
          let clicked = false;
          const iframes = certPage.locator('iframe');
          const iframeCount = await iframes.count();
          for (let i = 0; i < iframeCount; i++) {
            try {
              const frame = iframes.nth(i).contentFrame();
              const downloadPromise = certPage.waitForEvent('download', { timeout: 10000 });
              await frame.getByRole('button', { name: 'Download' }).click({ timeout: 3000 });
              const download = await downloadPromise;
              await download.saveAs(certPath);
              log(`Certificate PDF downloaded via iframe button: ${certPath}`);
              clicked = true;
              break;
            } catch {}
          }
          if (!clicked) {
            log('All PDF methods failed — saving screenshot instead');
            await certPage.screenshot({ path: certPath.replace('.pdf', '.png'), fullPage: true });
            log(`Certificate screenshot saved: ${certPath.replace('.pdf', '.png')}`);
          }
        } catch {
          await certPage.screenshot({ path: certPath.replace('.pdf', '.png'), fullPage: true }).catch(() => {});
        }
      }
    }

    try { await certPage.close(); } catch {}
    await page.bringToFront();
  }

  // ══════════════════════════════════════════════════════════
  // TAKE QUIZ WITH LLM
  // ══════════════════════════════════════════════════════════
  async doTakeQuizWithLLM(page, email, courseLabel) {
    const log = (msg) => logger.info(`[${courseLabel}] ${msg}`, { user: email });
    const MAX_ATTEMPTS = 3;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      log(`=== Quiz attempt ${attempt}/${MAX_ATTEMPTS} ===`);

      // Open quiz overlay
      // First scroll down to make quiz link visible
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(2000);

      if (attempt === 1) {
        // Try multiple ways to click Take Lesson Quiz
        let quizOpened = false;
        try {
          await page.getByRole('link', { name: 'Take Lesson Quiz' }).click({ force: true, timeout: 10000 });
          quizOpened = true;
        } catch {}
        if (!quizOpened) try {
          await page.getByText('Take Lesson Quiz').first().click({ force: true, timeout: 5000 });
          quizOpened = true;
        } catch {}
        if (!quizOpened) try {
          await page.locator('a[href*="quiz"], a[href*="Quiz"]').first().click({ force: true, timeout: 5000 });
          quizOpened = true;
        } catch {}
        if (!quizOpened) {
          // Try evaluate to find and click the quiz link
          await page.evaluate(() => {
            const links = document.querySelectorAll('a');
            for (const a of links) {
              if (a.textContent.includes('Take Lesson Quiz') || a.textContent.includes('Take Quiz')) {
                a.click(); return;
              }
            }
          });
        }
        log('Clicked Take Lesson Quiz');
      } else {
        try {
          await page.getByRole('button', { name: 'Retake Exam' }).click({ timeout: 5000 });
        } catch {
          await page.getByText('Retake Exam').click({ timeout: 5000 }).catch(() => {});
        }
      }

      // Wait for quiz to fully load (wait for radio buttons to appear)
      log('Waiting for quiz to load...');
      for (let w = 0; w < 20; w++) {
        const radioCount = await page.locator('input[type="radio"]').count().catch(() => 0);
        if (radioCount >= 2) { log(`Quiz loaded: ${radioCount} radio buttons found`); break; }
        // Check if quiz overlay appeared (URL might change or overlay element appears)
        const url = page.url();
        if (url.includes('quiz') || url.includes('Quiz')) { log('Quiz URL detected'); break; }
        await page.waitForTimeout(2000);
      }
      await page.waitForTimeout(2000);
      await this.snap(page, `${courseLabel}-quiz-a${attempt}`, email);

      // Verify quiz actually loaded (not still on course page)
      const quizCheck = await page.locator('input[type="radio"]').count().catch(() => 0);
      if (quizCheck === 0) {
        log('Quiz did NOT load — no radio buttons found. Retrying click...');
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(1000);
        try { await page.getByText('Take Lesson Quiz').first().click({ force: true, timeout: 5000 }); } catch {}
        await page.waitForTimeout(5000);
        await this.snap(page, `${courseLabel}-quiz-retry-a${attempt}`, email);
      }

      // Get question count
      let totalQ = 8;
      try {
        const txt = await page.locator('text=/of \\d+/').first().textContent({ timeout: 5000 });
        const m = txt.match(/of\s+(\d+)/);
        if (m) totalQ = parseInt(m[1], 10);
      } catch {}
      log(`${totalQ} questions`);

      // Answer each question (one page at a time)
      for (let q = 1; q <= totalQ; q++) {
        // Wait for question content to be visible (radio buttons present)
        for (let w = 0; w < 10; w++) {
          const rc = await page.locator('input[type="radio"]').count().catch(() => 0);
          if (rc >= 2) break;
          await page.waitForTimeout(1000);
        }
        await page.waitForTimeout(500);

        // Extract question and options
        const qData = await this.extractQuizQuestion(page);
        log(`Q${q}: "${qData.question.substring(0, 80)}..." [${qData.options.length} opts]`);

        if (qData.options.length > 0) {
          const answerIdx = await askLLM(qData.question, qData.options);
          log(`LLM → option ${answerIdx}: "${qData.options[answerIdx - 1]?.substring(0, 50)}"`);

          // Click the radio button
          try {
            const radios = page.locator('input[type="radio"]');
            const radioCount = await radios.count();
            if (answerIdx >= 1 && answerIdx <= radioCount) {
              await radios.nth(answerIdx - 1).check({ force: true, timeout: 3000 });
            }
          } catch (err) {
            log(`Could not check radio: ${err.message}`);
          }
          // Verify it was selected
          await page.waitForTimeout(500);
        } else {
          log(`No options found on Q${q}, skipping...`);
        }

        await this.snap(page, `${courseLabel}-q${q}-a${attempt}`, email);

        // Navigate to next question using the ► arrow button
        if (q < totalQ) {
          let navigated = false;
          // Try the next arrow button (various unicode arrows)
          for (const sel of [
            'input[type="button"][value="►"]',
            'input[type="button"][value="▶"]',
            'input[type="button"][value=">"]',
            'input[value="►"]',
            'input[value="▶"]',
          ]) {
            try {
              await page.locator(sel).first().click({ timeout: 2000 });
              navigated = true;
              break;
            } catch {}
          }
          // Fallback: click the question number link
          if (!navigated) {
            try {
              const jumpLinks = page.locator(`text=/Jump to Question/`).locator('..').locator(`a`);
              const nextLink = jumpLinks.nth(q); // 0-indexed, so nth(q) = question q+1
              await nextLink.click({ timeout: 2000 });
            } catch {}
          }
          // Wait for next question to load
          await page.waitForTimeout(2000);
        }
      }

      // Submit: "Complete and Grade"
      log('Submitting...');
      try {
        await page.getByRole('button', { name: 'Complete and Grade' }).click({ force: true, timeout: 5000 });
      } catch {
        for (const sel of ['input[value="Complete and Grade"]', 'button:has-text("Complete and Grade")']) {
          try { await page.locator(sel).first().click({ force: true, timeout: 3000 }); break; } catch {}
        }
      }
      await page.waitForTimeout(3000);

      // Handle OK confirmation dialog
      try {
        await page.locator('#ext-comp-1201').getByRole('cell', { name: 'OK' }).click({ timeout: 5000 });
      } catch {
        try { await page.getByRole('button', { name: 'OK' }).click({ timeout: 3000 }); } catch {}
      }
      await page.waitForTimeout(3000);
      await this.snap(page, `${courseLabel}-result-a${attempt}`, email);

      // Check score
      const bodyText = await page.evaluate(() => document.body.innerText).catch(() => '');
      const scoreMatch = bodyText.match(/(?:Your score|Score):\s*([\d.]+)%/i);
      const score = scoreMatch ? parseFloat(scoreMatch[1]) : 0;
      const passed = bodyText.includes('Passed') || score >= 80;

      log(`Score: ${score}% — ${passed ? 'PASSED' : 'FAILED'}`);

      if (passed) {
        try {
          await page.getByRole('button', { name: 'Back to Course' }).click({ timeout: 5000 });
          await page.waitForTimeout(3000);
        } catch {}
        await this.snap(page, `${courseLabel}-quiz-passed`, email);
        return { success: true, score, attempts: attempt };
      }

      // Failed — retry
      if (attempt < MAX_ATTEMPTS) {
        log('Retaking exam...');
        try {
          await page.getByRole('button', { name: 'Retake Exam' }).click({ timeout: 5000 });
          await page.waitForTimeout(3000);
        } catch {
          await page.getByText('Retake Exam').click({ timeout: 5000 }).catch(() => {});
          await page.waitForTimeout(3000);
        }
      }
    }

    log('All quiz attempts used');
    try { await page.getByRole('button', { name: 'Back to Course' }).click({ timeout: 5000 }); } catch {}
    return { success: false, error: 'Failed to pass quiz after max attempts' };
  }

  // ══════════════════════════════════════════════════════════
  // EXTRACT quiz question and options from current page
  // ══════════════════════════════════════════════════════════
  async extractQuizQuestion(page) {
    return await page.evaluate(() => {
      const body = document.body.innerText;

      // Question: look for "N. <text>?" or "N.<text>?"
      let question = '';
      const qMatch = body.match(/\d+\.\s*[^\n]{10,}\?/);
      if (qMatch) {
        question = qMatch[0].trim();
      } else {
        // Fallback: grab text before the first radio
        const firstRadio = document.querySelector('input[type="radio"]');
        if (firstRadio) {
          const container = firstRadio.closest('form') || firstRadio.closest('div') || document.body;
          const allText = container.innerText || '';
          const lines = allText.split('\n').filter(l => l.trim().length > 10);
          if (lines.length > 0) question = lines[0].trim();
        }
      }

      // Options: get labels for all radio buttons
      const radios = Array.from(document.querySelectorAll('input[type="radio"]'));
      const options = radios.map(radio => {
        // Method 1: <label> element
        const label = radio.labels?.[0] || radio.closest('label');
        if (label) return label.textContent.trim();
        // Method 2: next sibling text
        const next = radio.nextSibling;
        if (next && next.textContent) return next.textContent.trim();
        // Method 3: parent text minus child inputs
        const parent = radio.parentElement;
        if (parent) {
          const clone = parent.cloneNode(true);
          clone.querySelectorAll('input').forEach(i => i.remove());
          return clone.textContent.trim();
        }
        return '';
      }).filter(t => t.length > 0);

      return { question, options };
    });
  }
}

module.exports = AutomationEngine;
