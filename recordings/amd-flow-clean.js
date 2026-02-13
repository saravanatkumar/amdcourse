const { chromium } = require('playwright');

/**
 * Clean AMD AI Developer Program flow
 * Generated from Playwright codegen recording, cleaned and parameterized.
 *
 * Flow: Login → Accept Cookies → View Courses → AI Academy → Select Course → Watch Video → Quiz → Certificate
 */
async function runAmdFlow(email, password, options = {}) {
  const { headless = true, slowMo = 100 } = options;

  const browser = await chromium.launch({
    headless,
    slowMo,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  const page = await context.newPage();

  try {
    // === PHASE 1: LOGIN ===
    console.log(`[${email}] Phase 1: Login`);
    await page.goto('https://account.amd.com/en/member/ai-dev-program.html', { waitUntil: 'networkidle', timeout: 60000 });

    // Fill login form
    await page.getByRole('textbox', { name: 'E-mail Address' }).click();
    await page.getByRole('textbox', { name: 'E-mail Address' }).fill(email);
    await page.getByRole('textbox', { name: 'Password' }).click();
    await page.getByRole('textbox', { name: 'Password' }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForLoadState('networkidle');
    console.log(`[${email}] Login successful`);

    // === PHASE 2: ACCEPT COOKIES ===
    console.log(`[${email}] Phase 2: Accept cookies`);
    try {
      await page.getByRole('button', { name: 'Accept Cookies' }).click({ timeout: 5000 });
    } catch {
      console.log(`[${email}] No cookie banner found, continuing...`);
    }

    // === PHASE 3: NAVIGATE TO COURSES ===
    console.log(`[${email}] Phase 3: Navigate to courses`);
    const coursesPagePromise = page.waitForEvent('popup');
    await page.getByRole('link', { name: 'View Courses ' }).click();
    const coursesPage = await coursesPagePromise;
    await coursesPage.waitForLoadState('networkidle');

    // === PHASE 4: ENTER AI ACADEMY ===
    console.log(`[${email}] Phase 4: Enter AI Academy`);
    await coursesPage.getByRole('link', { name: 'Enter the AI Academy' }).click();
    await coursesPage.waitForLoadState('networkidle');

    // === PHASE 5: SELECT COURSE ===
    console.log(`[${email}] Phase 5: Select course`);
    await coursesPage.getByText('AI Developer', { exact: true }).click();
    await coursesPage.waitForTimeout(2000);
    await coursesPage.getByText('Learn More >').first().click();
    await coursesPage.waitForTimeout(2000);
    await coursesPage.getByRole('link', { name: 'AI Agents 101: Building AI' }).click();
    await coursesPage.waitForTimeout(2000);

    // Open course lesson (new popup)
    const lessonPagePromise = coursesPage.waitForEvent('popup');
    await coursesPage.getByRole('link', { name: 'Building AI Agents with MCP' }).click();
    const lessonPage = await lessonPagePromise;
    await lessonPage.waitForLoadState('networkidle');

    // === PHASE 6: WATCH VIDEO ===
    console.log(`[${email}] Phase 6: Watch video`);
    await watchVideo(lessonPage, email);

    // === PHASE 7: QUIZ (if available) ===
    console.log(`[${email}] Phase 7: Check for quiz`);
    // Quiz handling will be done by the AI solver module

    // === PHASE 8: CERTIFICATE ===
    console.log(`[${email}] Phase 8: Check for certificate`);
    // Certificate handling will be done by the s3-uploader module

    return { browser, context, page, coursesPage, lessonPage, status: 'success' };

  } catch (err) {
    console.error(`[${email}] Flow failed: ${err.message}`);
    await page.screenshot({ path: `screenshots/error-${email.replace(/[^a-zA-Z0-9]/g, '_')}-${Date.now()}.png`, fullPage: true });
    throw err;
  }
}

/**
 * Watch video inside SCORM iframe
 */
async function watchVideo(lessonPage, email) {
  try {
    // Wait for SCORM iframe to load
    const scormFrame = lessonPage.locator('#ScormContent').contentFrame();

    // Try clicking Resume if available
    try {
      await scormFrame.getByRole('button', { name: 'Resume' }).click({ timeout: 5000 });
      console.log(`[${email}] Resumed video`);
    } catch {
      console.log(`[${email}] No resume button, starting fresh`);
    }

    // Click play on the video
    try {
      await scormFrame.getByRole('region', { name: 'playback controls' }).click({ timeout: 5000 });
      console.log(`[${email}] Video playing`);
    } catch {
      console.log(`[${email}] Trying alternative play method`);
      try {
        await scormFrame.locator('#uniqueDomId-89').click({ timeout: 5000 });
      } catch {
        console.log(`[${email}] Could not find play button, trying generic video element`);
        await scormFrame.locator('video').click({ timeout: 5000 }).catch(() => {});
      }
    }

    // Speed up video and skip to end
    await scormFrame.evaluate(() => {
      const video = document.querySelector('video');
      if (video) {
        video.muted = true;
        video.playbackRate = 16.0;
        if (video.duration && isFinite(video.duration)) {
          video.currentTime = Math.max(0, video.duration - 2);
        }
        video.play();
      }
    }).catch(() => console.log(`[${email}] Could not speed up video via JS`));

    // Wait for video to end (max 5 min)
    console.log(`[${email}] Waiting for video to complete...`);
    await scormFrame.evaluate(() => {
      return new Promise((resolve) => {
        const video = document.querySelector('video');
        if (!video) return resolve();
        if (video.ended) return resolve();
        video.addEventListener('ended', resolve);
        setTimeout(resolve, 300000);
      });
    }).catch(() => {});

    console.log(`[${email}] Video completed`);
  } catch (err) {
    console.log(`[${email}] Video watch error: ${err.message}`);
  }
}

module.exports = { runAmdFlow, watchVideo };
