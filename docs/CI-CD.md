# CI/CD Pipeline Documentation

This document explains the Continuous Integration and Continuous Deployment (CI/CD) setup for the HAIN project.

## Overview

The HAIN project uses **GitHub Actions** to automate:
- Code quality checks (linting, type-checking)
- Security audits
- Mobile app builds via **EAS Build**
- Server deployments
- Automatic release creation

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              HAIN CI/CD Pipeline                            │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│   ┌─────────────┐    ┌─────────────┐    ┌─────────────┐    ┌────────────┐  │
│   │   Commit    │───▶│    Lint     │───▶│    Build    │───▶│   Deploy   │  │
│   │   / PR      │    │ Type-check  │    │   (EAS)     │    │  (Server)  │  │
│   └─────────────┘    └─────────────┘    └─────────────┘    └────────────┘  │
│                                                                             │
│   ┌─────────────┐    ┌─────────────┐    ┌─────────────┐                    │
│   │  Tag Push   │───▶│  Changelog  │───▶│   Release   │                    │
│   │   (v*)      │    │  Generate   │    │  + Submit   │                    │
│   └─────────────┘    └─────────────┘    └─────────────┘                    │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Workflows

### 1. Mobile CI/CD (`mobile-ci.yml`)

**Triggers:**
- Push to `main` or `develop` (files in `mobile/`)
- Pull requests to `main` or `develop`

**Jobs:**

| Job | Description | When |
|-----|-------------|------|
| `lint-and-typecheck` | Runs ESLint and TypeScript compiler | Always |
| `build-preview` | Creates preview APK via EAS | On PRs |
| `build-production` | Creates production build + auto-submits to store | On push to `main` |

**Flow:**
```
PR Created → Lint → Type Check → EAS Preview Build
                                      ↓
                              Preview APK available
                              for testing

Push to main → Lint → Type Check → EAS Production Build
                                         ↓
                                  Auto-submit to
                                  Google Play Store
```

---

### 2. Server CI/CD (`server-ci.yml`)

**Triggers:**
- Push to `main` or `develop` (files in `server/`)
- Pull requests

**Jobs:**

| Job | Description | When |
|-----|-------------|------|
| `lint-and-test` | Syntax check and tests | Always |
| `deploy-production` | Deploy to hosting platform | On push to `main` |

**Supported Deployment Platforms:**
- Railway
- Render
- Fly.io

To enable deployment, uncomment your preferred platform in the workflow file.

---

### 3. PR Checks (`pr-checks.yml`)

**Triggers:**
- All pull requests

**Jobs:**

| Job | Description |
|-----|-------------|
| `commitlint` | Validates commit messages follow [Conventional Commits](https://conventionalcommits.org) |
| `security-audit` | Runs `npm audit` on both mobile and server |
| `labeler` | Auto-labels PRs based on changed files |

**Auto-Labels:**
| Label | Files |
|-------|-------|
| `mobile` | `mobile/**` |
| `server` | `server/**` |
| `api` | `server/src/routes/**` |
| `ui` | `mobile/src/screens/**`, `mobile/src/components/**` |
| `ci` | `.github/**` |

---

### 4. Release (`release.yml`)

**Triggers:**
- Git tag push matching `v*` (e.g., `v1.0.0`, `v2.1.0-beta`)

**Jobs:**

| Job | Description |
|-----|-------------|
| `create-release` | Generates changelog and creates GitHub Release |
| `build-and-submit` | Builds production app and submits to stores |

**Creating a Release:**
```bash
# Tag the release
git tag v1.0.0
git push origin v1.0.0

# This triggers:
# 1. Changelog generation from commits
# 2. GitHub Release creation
# 3. EAS production build
# 4. Auto-submit to Google Play
```

---

## Required Secrets

Configure these in **GitHub → Settings → Secrets and variables → Actions**:

### Required

| Secret | Description | How to Get |
|--------|-------------|------------|
| `EXPO_TOKEN` | Expo access token for EAS builds | [expo.dev/accounts/[account]/settings/access-tokens](https://expo.dev) |

### Optional (for server deployment)

| Secret | Description | Platform |
|--------|-------------|----------|
| `RAILWAY_TOKEN` | Railway API token | Railway dashboard |
| `RENDER_DEPLOY_HOOK` | Render deploy webhook URL | Render dashboard |
| `FLY_API_TOKEN` | Fly.io API token | `fly auth token` |

---

## Setup Instructions

### Step 1: Generate Expo Token

1. Go to [expo.dev](https://expo.dev) and sign in
2. Navigate to **Account Settings → Access Tokens**
3. Create a new token with name `github-actions`
4. Copy the token

### Step 2: Add GitHub Secrets

1. Go to your GitHub repository
2. Click **Settings → Secrets and variables → Actions**
3. Click **New repository secret**
4. Add `EXPO_TOKEN` with the value from Step 1

### Step 3: Configure EAS (already done)

Your `mobile/eas.json` is already configured with build profiles:
- `development` - For local development
- `preview` - For PR testing (internal distribution)
- `production` - For store submission

### Step 4: Server Deployment (Optional)

Choose a deployment platform and configure:

**Railway:**
```bash
# Install Railway CLI
npm i -g @railway/cli

# Login and get token
railway login
railway whoami  # Verify logged in
```

**Render:**
1. Create a new Web Service on Render
2. Connect your GitHub repo
3. Copy the Deploy Hook URL from Settings

**Fly.io:**
```bash
# Install Fly CLI
curl -L https://fly.io/install.sh | sh

# Login and get token
fly auth login
fly auth token  # Copy this token
```

---

## Commit Message Format

Use [Conventional Commits](https://conventionalcommits.org) for automatic changelog generation:

```
<type>(<scope>): <description>

[optional body]

[optional footer]
```

**Types:**
| Type | Description | Changelog Section |
|------|-------------|-------------------|
| `feat` | New feature | Features |
| `fix` | Bug fix | Bug Fixes |
| `docs` | Documentation | Documentation |
| `style` | Formatting | Styling |
| `refactor` | Code refactoring | Refactor |
| `perf` | Performance improvement | Performance |
| `test` | Adding tests | Testing |
| `chore` | Maintenance | Miscellaneous |

**Examples:**
```bash
git commit -m "feat(auth): add Google sign-in support"
git commit -m "fix(pantry): resolve duplicate item bug"
git commit -m "docs: update API documentation"
```

---

## Branch Strategy

```
main (production)
  │
  ├── develop (staging)
  │     │
  │     ├── feature/user-auth
  │     ├── feature/meal-suggestions
  │     └── fix/login-error
  │
  └── hotfix/critical-bug
```

| Branch | Purpose | Deploys To |
|--------|---------|------------|
| `main` | Production-ready code | Production |
| `develop` | Integration branch | Staging (optional) |
| `feature/*` | New features | Preview builds on PR |
| `fix/*` | Bug fixes | Preview builds on PR |
| `hotfix/*` | Urgent production fixes | Direct to production |

---

## Workflow Files Summary

```
.github/
├── workflows/
│   ├── mobile-ci.yml      # Mobile app CI/CD
│   ├── server-ci.yml      # Server CI/CD
│   ├── pr-checks.yml      # PR validation
│   └── release.yml        # Release automation
├── labeler.yml            # PR auto-labeling rules
└── cliff.toml             # Changelog generation config
```

---

## Troubleshooting

### Build Failing on EAS

1. Check the EAS build logs at [expo.dev](https://expo.dev)
2. Ensure `EXPO_TOKEN` secret is set correctly
3. Verify `eas.json` configuration

### Commit Lint Failing

Your commit message doesn't follow conventional commits format:
```bash
# Wrong
git commit -m "fixed the bug"

# Correct
git commit -m "fix(auth): resolve login validation error"
```

### Security Audit Warnings

These are non-blocking but should be addressed:
```bash
cd mobile && npm audit fix
cd server && npm audit fix
```

---

## Manual Commands

### Trigger EAS Build Locally
```bash
cd mobile
eas build --platform android --profile preview
```

### Run Lint Locally
```bash
# Mobile
cd mobile && npm run lint

# Server (add lint script if needed)
cd server && npx eslint .
```

### Create Release Manually
```bash
git tag v1.0.0 -m "Release version 1.0.0"
git push origin v1.0.0
```
