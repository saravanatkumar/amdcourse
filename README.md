# AMD AI Developer Program — Course Automation

Automated course completion for the AMD AI Academy's AI Developer program. Handles login, video watching at 8x speed, AI-powered quiz solving (GPT-4o), and certificate PDF download — for multiple users in parallel.

## Supported Courses

| # | Course | Actions |
|---|--------|---------|
| 1 | **AI Agents 101**: Building AI Agents with MCP and Open-Source Inference | Video + Labs + Quiz |
| 2 | **AI Agents 201**: Design to Deployment: A Guide to Multi-Agent Systems | Video + Labs + Quiz |

## How It Works

```
┌─────────────────────────────────────────────────────────────────┐
│  1. LOGIN          →  learning.amd.com (SSO)                    │
│  2. NAVIGATE       →  AI Academy → AI Developer                 │
│  3. FOR EACH COURSE:                                            │
│     ├─ Check enrollment → enroll if needed                      │
│     ├─ Read status (Lecture / Labs / Quiz)                       │
│     ├─ Skip already completed tasks                             │
│     ├─ Labs checkbox ✓                                          │
│     ├─ Video → popup → SCORM player → 8x speed → auto-close    │
│     ├─ Quiz → LLM answers → submit → retry if < 80%            │
│     └─ Certificate → PDF download                               │
│  4. NAVIGATE BACK  →  Repeat for next course                    │
└─────────────────────────────────────────────────────────────────┘
```

## Smart Features

- **Status-aware**: Reads Lecture/Labs/Quiz status before each action; skips completed tasks
- **Enrollment check**: Auto-detects enrolled vs. not; enrolls if needed
- **Full-complete shortcut**: If all 3 tasks done → skips straight to certificate
- **LLM quiz solving**: Uses GPT-4o to answer quiz questions; retries up to 3x if score < 80%
- **Certificate finder** (3 paths):
  1. Course listing page (Learn More > → View Certificate)
  2. Profile page fallback (account.amd.com → AI Academy → course)
  3. Navigates back if cert is still generating
- **PDF download**: `page.pdf()` primary, iframe URL fetch backup, screenshot last resort
- **Numbered screenshots**: Every major step is captured for debugging

## Project Structure

```
├── src/
│   ├── index.js          # Main orchestrator — entry point
│   ├── automation.js     # Core automation engine (v5)
│   ├── ai-solver.js      # LLM quiz solver (OpenAI GPT-4o)
│   ├── config.js         # Configuration (.env loader)
│   ├── logger.js         # Winston logging (console + file)
│   ├── credentials.js    # CSV credential loader
│   ├── recorder.js       # Playwright codegen launcher
│   └── s3-uploader.js    # Certificate upload to S3 (optional)
├── recordings/           # Playwright recordings (reference)
├── certificates/         # Downloaded certificate PDFs
├── screenshots/          # Step-by-step screenshots
├── logs/                 # automation.log, error.log, reports
├── credentials.csv       # User email/password list
├── .env                  # API keys and config
├── Dockerfile
├── docker-compose.yml
└── package.json
```

## Quick Start

### 1. Install

```bash
npm install
npx playwright install chromium
```

### 2. Configure

```bash
cp .env.example .env
```

Edit `.env`:
```env
OPENAI_API_KEY=sk-your-key-here
AI_MODEL=gpt-4o
HEADLESS=false          # Set true for headless (server/CI)
VIDEO_SPEED=8           # Video playback speed (1-16)
```

### 3. Add users

Edit `credentials.csv`:
```csv
email,password
user1@gmail.com,Password123
user2@gmail.com,Password456
```

### 4. Run

```bash
# Single user (first in CSV) — for testing
npm run start:single

# All users in parallel
npm start
```

### 5. Record a new flow (optional)

If the course platform changes, re-record:
```bash
npm run record
```
Walk through the flow manually, then close the browser. Recording saves to `recordings/`.

## Configuration (.env)

| Variable | Description | Default |
|----------|-------------|---------|
| `OPENAI_API_KEY` | OpenAI API key for quiz solving | **required** |
| `AI_MODEL` | AI model to use | `gpt-4o` |
| `COURSE_URL` | Entry URL | `https://learning.amd.com/` |
| `HEADLESS` | Run browser without GUI | `true` |
| `VIDEO_SPEED` | Video playback multiplier | `8` |
| `MAX_CONCURRENT` | Parallel browser sessions | `3` |
| `MAX_RETRIES` | Retry attempts per user | `3` |
| `AWS_ACCESS_KEY_ID` | AWS key (optional, for S3 upload) | — |
| `AWS_SECRET_ACCESS_KEY` | AWS secret (optional) | — |
| `S3_BUCKET_NAME` | S3 bucket for certificates | — |

## Output

### Certificates
Downloaded as PDF to `certificates/`:
```
certificates/user1_gmail_com_101_cert.pdf
certificates/user1_gmail_com_201_cert.pdf
```

### Screenshots
Numbered step-by-step in `screenshots/`:
```
01-after-login-user1_gmail_com.png
02-ai-developer-user1_gmail_com.png
03-101-learn-more-user1_gmail_com.png
...
```

### Logs & Reports
- **Console**: Real-time progress with timestamps
- **File**: `logs/automation.log` (all), `logs/error.log` (errors)
- **Reports**: `logs/report-<timestamp>.json` (per-run JSON summary)

## AWS EC2 Deployment

### Launch Instance

1. **AMI**: Ubuntu 22.04 LTS
2. **Type**: `t3.medium` (4GB RAM minimum)
3. **Storage**: 20GB+ gp3
4. **Security Group**: SSH (port 22)
5. **User Data**: Paste `deploy/ec2-userdata.sh`

### Run on EC2

```bash
ssh -i key.pem ubuntu@<ip>
cd /opt/app
nano .env               # Add OPENAI_API_KEY
nano credentials.csv    # Add users
docker-compose up -d
docker-compose logs -f
```

## Architecture

```
index.js
  └── For each user in credentials.csv:
        └── AutomationEngine.runForUser(email, password)
              ├── doLogin()                    # SSO login
              ├── doNavigateToAIDeveloper()     # AI Academy → AI Developer
              ├── doCourse(course1)             # Intelligent state machine
              │     ├── Phase 1: Learn More >
              │     ├── Phase 2: Check enrollment
              │     ├── Phase 3: Enter course
              │     ├── Phase 4: Read statuses
              │     ├── Phase 5: Skip if all complete
              │     ├── Phase 6: Labs checkbox
              │     ├── Phase 7: SCORM video (popup)
              │     ├── Phase 8: Re-read statuses
              │     ├── Phase 9: Quiz (LLM)
              │     └── Phase 10: Certificate (PDF)
              ├── doNavigateBackToAIDeveloper()
              └── doCourse(course2)             # Same flow
```
