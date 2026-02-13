const OpenAI = require('openai');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const logger = require('./logger');

let openai = null;
const CACHE_FILE = path.join(config.baseDir, 'quiz-cache.json');

function getClient() {
  if (!openai) {
    openai = new OpenAI({ apiKey: config.openaiApiKey });
  }
  return openai;
}

// ── Local Q&A Cache ──
function loadCache() {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf-8'));
    }
  } catch { /* corrupted cache, start fresh */ }
  return {};
}

function saveCache(cache) {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2), 'utf-8');
  } catch (err) {
    logger.warn(`Failed to save quiz cache: ${err.message}`);
  }
}

function cacheKey(question, options) {
  // Normalize: trim, lowercase, collapse whitespace
  const q = question.replace(/\s+/g, ' ').trim().toLowerCase();
  const opts = options.map(o => o.replace(/\s+/g, ' ').trim().toLowerCase()).join('|');
  return `${q}::${opts}`;
}

/**
 * Ask LLM a multiple-choice question and get the 1-indexed answer number.
 * Returns the option number (1-based) or 1 as fallback.
 */
async function askLLM(question, options) {
  // Check local cache first
  const cache = loadCache();
  const key = cacheKey(question, options);
  if (cache[key] !== undefined) {
    const cached = cache[key];
    if (cached >= 1 && cached <= options.length) {
      logger.info(`Quiz cache HIT → option ${cached} (saved API call)`);
      return cached;
    }
  }

  // Cache miss → call LLM API
  logger.info('Quiz cache MISS → calling LLM API...');
  const client = getClient();

  let prompt = `You are an expert on AI agents, LLMs, MCP (Model Context Protocol), and AMD AI technologies.\n`;
  prompt += `Answer this multiple-choice quiz question. Respond with ONLY the number of the correct option.\n\n`;
  prompt += `Question: ${question}\n\nOptions:\n`;
  options.forEach((opt, i) => {
    prompt += `${i + 1}. ${opt}\n`;
  });
  prompt += `\nRespond with ONLY the number (e.g. "2"). Nothing else.`;

  try {
    const response = await client.chat.completions.create({
      model: config.aiModel,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 10,
      temperature: 0,
    });

    const raw = response.choices[0].message.content.trim();
    const num = parseInt(raw, 10);
    if (num >= 1 && num <= options.length) {
      // Save to cache
      cache[key] = num;
      saveCache(cache);
      logger.info(`Cached answer for: "${question.substring(0, 50)}..." → ${num}`);
      return num;
    }
    logger.warn(`LLM returned unexpected: "${raw}", defaulting to 1`);
    return 1;
  } catch (err) {
    logger.error(`LLM API error: ${err.message}`);
    return 1;
  }
}

module.exports = { askLLM };
