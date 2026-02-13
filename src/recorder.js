const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const logger = require('./logger');

/**
 * RECORDER - Run this ONCE on your local machine.
 * 
 * It opens a real Chrome browser and records every action you take:
 *   - Clicks, typing, navigation, scrolls
 *   - Page URLs and selectors
 * 
 * The recorded actions are saved as a JSON file in /recordings/
 * The automation engine will replay these actions for each user.
 * 
 * Usage: npm run record
 */

async function startRecording() {
  logger.info('=== BROWSER RECORDER ===');
  logger.info('A Chrome browser will open. Do the FULL flow manually:');
  logger.info('  1. Go to the course platform login page');
  logger.info('  2. Login with any test account');
  logger.info('  3. Navigate to the course and enroll');
  logger.info('  4. Watch a video (let it play or skip through)');
  logger.info('  5. Go to a quiz and answer questions');
  logger.info('  6. Download/view the certificate');
  logger.info('  7. Close the browser when done');
  logger.info('');
  logger.info('Every action will be recorded and saved.');
  logger.info('=============================\n');

  const actions = [];
  let stepCounter = 0;

  const browser = await chromium.launch({
    headless: false,  // Must be visible for recording
    slowMo: 50,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    recordVideo: { dir: config.recordingsDir },
  });

  const page = await context.newPage();

  // Navigate to the course URL automatically
  if (config.courseUrl) {
    logger.info(`Navigating to: ${config.courseUrl}`);
    await page.goto(config.courseUrl, { waitUntil: 'networkidle', timeout: 30000 });
  }

  // Track navigation
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      stepCounter++;
      actions.push({
        step: stepCounter,
        type: 'navigate',
        url: frame.url(),
        timestamp: new Date().toISOString(),
      });
      logger.info(`[${stepCounter}] Navigated to: ${frame.url()}`);
    }
  });

  // Intercept console to detect quiz/video elements
  page.on('console', (msg) => {
    if (msg.type() === 'log') {
      logger.debug(`Console: ${msg.text()}`);
    }
  });

  // Expose a helper function the user can call from browser console
  // to mark specific phases (login, enroll, watch, quiz, certificate)
  await context.exposeFunction('markPhase', (phase) => {
    stepCounter++;
    actions.push({
      step: stepCounter,
      type: 'phase_marker',
      phase: phase,
      url: page.url(),
      timestamp: new Date().toISOString(),
    });
    logger.info(`[${stepCounter}] *** PHASE: ${phase} ***`);
  });

  // Inject click/input tracking script into every page
  await context.addInitScript(() => {
    document.addEventListener('click', (e) => {
      const el = e.target;
      const info = {
        tag: el.tagName,
        id: el.id || null,
        class: el.className || null,
        text: el.innerText?.substring(0, 100) || null,
        href: el.href || null,
        type: el.type || null,
        name: el.name || null,
        selector: generateSelector(el),
      };
      window.__recordedClicks = window.__recordedClicks || [];
      window.__recordedClicks.push(info);
    }, true);

    document.addEventListener('input', (e) => {
      const el = e.target;
      const info = {
        tag: el.tagName,
        id: el.id || null,
        name: el.name || null,
        type: el.type || null,
        placeholder: el.placeholder || null,
        selector: generateSelector(el),
        isPassword: el.type === 'password',
      };
      window.__recordedInputs = window.__recordedInputs || [];
      window.__recordedInputs.push(info);
    }, true);

    function generateSelector(el) {
      if (el.id) return `#${el.id}`;
      if (el.name) return `[name="${el.name}"]`;
      if (el.getAttribute('data-testid')) return `[data-testid="${el.getAttribute('data-testid')}"]`;
      if (el.getAttribute('aria-label')) return `[aria-label="${el.getAttribute('aria-label')}"]`;

      // Build a CSS path
      const parts = [];
      let current = el;
      while (current && current !== document.body) {
        let selector = current.tagName.toLowerCase();
        if (current.id) {
          selector = `#${current.id}`;
          parts.unshift(selector);
          break;
        }
        if (current.className && typeof current.className === 'string') {
          const cls = current.className.trim().split(/\s+/).slice(0, 2).join('.');
          if (cls) selector += `.${cls}`;
        }
        parts.unshift(selector);
        current = current.parentElement;
      }
      return parts.join(' > ');
    }

    // Show helper instructions
    console.log('%c=== RECORDER ACTIVE ===', 'color: green; font-size: 16px; font-weight: bold;');
    console.log('%cTip: Run markPhase("login"), markPhase("enroll"), markPhase("watch"), markPhase("quiz"), markPhase("certificate") in console to mark phases', 'color: blue; font-size: 12px;');
  });

  // Periodically collect recorded clicks/inputs from the page
  const collectInterval = setInterval(async () => {
    try {
      const clicks = await page.evaluate(() => {
        const data = window.__recordedClicks || [];
        window.__recordedClicks = [];
        return data;
      });

      for (const click of clicks) {
        stepCounter++;
        actions.push({
          step: stepCounter,
          type: 'click',
          ...click,
          url: page.url(),
          timestamp: new Date().toISOString(),
        });
        logger.info(`[${stepCounter}] Click: ${click.selector} (${click.text?.substring(0, 50) || 'no text'})`);
      }

      const inputs = await page.evaluate(() => {
        const data = window.__recordedInputs || [];
        window.__recordedInputs = [];
        return data;
      });

      for (const input of inputs) {
        stepCounter++;
        actions.push({
          step: stepCounter,
          type: 'input',
          ...input,
          url: page.url(),
          timestamp: new Date().toISOString(),
        });
        const field = input.isPassword ? '(password field)' : (input.name || input.placeholder || 'unknown');
        logger.info(`[${stepCounter}] Input: ${field} -> ${input.selector}`);
      }
    } catch (e) {
      // Page might have navigated, ignore
    }
  }, 500);

  // Wait for browser to close
  await new Promise((resolve) => {
    browser.on('disconnected', resolve);
  });

  clearInterval(collectInterval);

  // Save recording
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const recordingFile = path.join(config.recordingsDir, `recording-${timestamp}.json`);

  const recording = {
    metadata: {
      recordedAt: new Date().toISOString(),
      totalSteps: actions.length,
      phases: actions.filter(a => a.type === 'phase_marker').map(a => a.phase),
    },
    actions: actions,
  };

  fs.writeFileSync(recordingFile, JSON.stringify(recording, null, 2));
  logger.info(`\nRecording saved to: ${recordingFile}`);
  logger.info(`Total actions recorded: ${actions.length}`);

  // Also generate a Playwright script from the recording
  const scriptFile = path.join(config.recordingsDir, `replay-${timestamp}.js`);
  generateReplayScript(recording, scriptFile);
  logger.info(`Replay script generated: ${scriptFile}`);

  return recordingFile;
}

function generateReplayScript(recording, outputFile) {
  const lines = [
    '// Auto-generated replay script from recording',
    '// Review and adjust selectors as needed before using in production',
    '',
    'const { chromium } = require("playwright");',
    '',
    'async function replay(email, password) {',
    '  const browser = await chromium.launch({ headless: true });',
    '  const page = await browser.newPage();',
    '',
  ];

  let currentPhase = 'setup';
  for (const action of recording.actions) {
    if (action.type === 'phase_marker') {
      currentPhase = action.phase;
      lines.push(`  // === PHASE: ${action.phase.toUpperCase()} ===`);
      continue;
    }

    if (action.type === 'navigate') {
      lines.push(`  await page.goto('${action.url}');`);
      lines.push(`  await page.waitForLoadState('networkidle');`);
      continue;
    }

    if (action.type === 'click' && action.selector) {
      lines.push(`  await page.click('${action.selector}'); // ${action.text?.substring(0, 40) || ''}`);
      continue;
    }

    if (action.type === 'input' && action.selector) {
      if (action.isPassword) {
        lines.push(`  await page.fill('${action.selector}', password);`);
      } else if (action.name === 'email' || action.type === 'email' || action.placeholder?.toLowerCase().includes('email')) {
        lines.push(`  await page.fill('${action.selector}', email);`);
      } else {
        lines.push(`  await page.fill('${action.selector}', ''); // TODO: set value`);
      }
      continue;
    }
  }

  lines.push('  await browser.close();');
  lines.push('}');
  lines.push('');
  lines.push('module.exports = { replay };');

  fs.writeFileSync(outputFile, lines.join('\n'));
}

// Run if called directly
if (require.main === module) {
  startRecording().catch((err) => {
    logger.error('Recording failed:', err);
    process.exit(1);
  });
}

module.exports = { startRecording };
