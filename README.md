# HAIN: A Smart Mobile Application for Community Recipe Sharing, Personalized Meal Planning, and Recommendation Using Mistral 7B Instruct Model

## Project Overview

HAIN is a mobile application designed to help Filipino households and individuals discover and share recipes, plan meals, manage pantry ingredients, and reduce daily meal decision fatigue. The system provides personalized meal recommendations using the Mistral 7B Instruct Model, an AI cooking assistant, meal planning, and grocery-list generation.

This repository is an umbrella repository containing the HAIN mobile application, mobile backend, administrative dashboard, and dashboard backend.

## Project Objectives

- Help users discover and share recipes suited to their meal-planning needs.
- Generate meal suggestions based on available pantry ingredients and dietary preferences.
- Support meal planning, grocery-list generation, pantry management, and food logging.
- Provide an AI cooking assistant to support users during cooking sessions.
- Provide administrative tools for managing users, recipes, moderation, reports, audits, and platform operations.

## Key Features

### Mobile Application

- Account registration, login, email verification, password recovery, and Google sign-in.
- Recipe browsing, recipe details, suggestions, meal plans, and cooking support.
- Pantry management, grocery lists, and food logging.
- Social feed with posts, comments, likes, bookmarks, follows, blocking, and reporting.
- Profile, privacy, notification, upload, data-export, and payment-related workflows.
- AI assistant and voice-related features exposed through the mobile backend.

### Mobile Backend

- Authentication and account management APIs.
- Recipe, meal-plan, pantry, grocery, feed, food-log, and data-export APIs.
- Media upload handling and administrative endpoints.
- AI-assisted features, vector-related services, email notifications, and payment integrations where configured.

### Admin Dashboard

- Dashboard statistics and system health views.
- User and administrator management.
- Recipe management, taxonomy, imports, metadata review, normalization, and enrichment.
- Content moderation, reports, audit logs, notifications, and ads management.
- Settings, diagnostics, exports, and recipe automation controls.

### Dashboard Backend

- Protected administrative API routes.
- JWT authentication and role-based authorization.
- PostgreSQL-backed user, recipe, moderation, report, audit, settings, and automation services.
- AI-assisted recipe processing and moderation integrations where enabled.

## System Architecture

HAIN is composed of four runtime components:

```text
Mobile Application
        |
        v
Mobile Backend
        |
        +--> PostgreSQL / Neon
        +--> Pinecone, media, AI, email, and payment services

Admin Dashboard
        |
        v
Dashboard Backend
        |
        +--> PostgreSQL
        +--> AI, media, moderation, and automation services
```

The mobile application communicates with the Mobile Backend through HTTP APIs. The Admin Dashboard communicates with the Dashboard Backend through HTTP APIs under `/api`. The two backend services are separate applications and have separate configuration requirements.

External integrations are optional or deployment-dependent. They require their corresponding credentials and configuration values to be supplied locally.

## Technology Stack

| Component | Technologies |
|---|---|
| Mobile Application | React Native, Expo, TypeScript, Expo Router, React Navigation, NativeWind, Zustand, Axios, AsyncStorage |
| Mobile Backend | Node.js, Express, PostgreSQL/Neon, JWT, bcrypt, Pinecone, Cloudinary, Mistral, email services, PayMongo-related services |
| Admin Dashboard | React, TypeScript, Vite, React Router, Axios, Tailwind CSS, Recharts, Lucide React, jsPDF |
| Dashboard Backend | Node.js, Express, TypeScript, PostgreSQL, JWT, role-based authorization, Helmet, CORS, rate limiting, OpenAI, Mistral, Cloudinary |

## Repository Structure

```text
HAIN-THESIS-SUBMISSION-FINAL/
├── Mobile/
│   ├── mobile/              # Expo/React Native application
│   └── server/              # Mobile application backend
├── Dashboard/               # React/Vite administrative dashboard
├── Dashboard-Backend/       # TypeScript/Express dashboard API
├── CSTHESIS2-HAIN-Manuscript - 11302026.pdf
├── .gitignore
└── README.md
```

The revised thesis manuscript is included at the repository root:

[`CSTHESIS2-HAIN-Manuscript - 11302026.pdf`](./CSTHESIS2-HAIN-Manuscript%20-%2011302026.pdf)

## Installation and Setup

### Prerequisites

Install the following before running the components:

- Node.js. The mobile guide specifies Node.js 18 or later; use a version compatible with the installed project dependencies.
- npm.
- Git.
- Expo Go or an appropriate Android/iOS development environment for mobile testing.
- A PostgreSQL-compatible database for the backend services.
- Credentials for any external services enabled by the selected deployment.

Each component has its own `package.json`. Install dependencies from that component's directory.

### Mobile Application

```text
cd Mobile/mobile
npm install
```

The Android build configuration references `mobile/google-services.json`. Android development or builds that use Google services require a valid project configuration file supplied according to the deployment environment.

### Mobile Backend

```text
cd Mobile/server
npm install
```

The Mobile Backend requires a configured PostgreSQL/Neon database and any external services enabled by the deployment. Do not place credentials in source files.

### Admin Dashboard

```text
cd Dashboard
npm install
```

The dashboard requires the base URL of the Dashboard Backend through local environment configuration.

### Dashboard Backend

```text
cd Dashboard-Backend
npm install
```

The Dashboard Backend requires a PostgreSQL database and its corresponding schema. SQL files are available under `Dashboard-Backend/sql`.

The repository contains migration and seed scripts, but this README does not prescribe an execution order. Migration and seed commands can modify database contents and should be reviewed by the project maintainer before use.

## Environment Configuration

Environment files are intentionally not included in this repository. Create local environment files only on the machine where the component is being run, and provide values through a secure secret-management process.

Do not commit passwords, API keys, tokens, private keys, production database URLs, or other credentials.

### Mobile Application Variables

```text
EXPO_PUBLIC_API_URL
EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID
```

### Mobile Backend Variables

The following variables are used by the current source. Some are required only when the related integration or feature is enabled:

```text
ACCESS_TOKEN_EXPIRES_IN
ADMIN_API_KEY
ALLOWED_ORIGINS
CLOUDINARY_API_KEY
CLOUDINARY_API_SECRET
CLOUDINARY_CLOUD_NAME
CRON_SECRET
DATABASE_URL
ELEVENLABS_API_KEY
ELEVENLABS_VOICE_ID
EMAIL_ASSET_URL
EVAL_LAB_ENABLED
GOOGLE_WEB_CLIENT_ID
JWT_SECRET
MAX_ACTIVE_REFRESH_TOKENS_PER_USER
MISTRAL_AGENT_ID
MISTRAL_API_KEY
MISTRAL_INO_AGENT_ID
MISTRAL_MEAL_AGENT_ID
MISTRAL_MODERATION_MODEL
MISTRAL_PANTRY_VOICE_MODEL
MISTRAL_RECIPE_AGENT_ID
PAYMONGO_SECRET_KEY
PAYMONGO_WEBHOOK_SECRET
PINECONE_API_KEY
PINECONE_INDEX
PORT
RECIPE_VECTOR_SYNC_ENABLED
REFRESH_TOKEN_EXPIRES_IN_DAYS
RESEND_API_KEY
RESEND_FROM
SERVER_URL
YOUTUBE_API_KEY
```

### Dashboard Variables

```text
VITE_API_URL
```

### Dashboard Backend Variables

Some variables below control optional automation or AI integrations:

```text
AUTO_MODERATION_ENABLED
CLOUDINARY_API_KEY
CLOUDINARY_API_SECRET
CLOUDINARY_CLOUD_NAME
DATABASE_URL
FRONTEND_URL
JWT_SECRET
METADATA_AI_ENABLED
MISTRAL_API_KEY
MISTRAL_MODEL
MISTRAL_NORMALIZER_AGENT_ID
MISTRAL_NORMALIZER_TIMEOUT_MS
MISTRAL_TIMEOUT_MS
OPENAI_API_KEY
PORT
RECIPE_AUTOMATION_CRON_TOKEN
RECIPE_IMPORT_BATCH_SIZE
RECIPE_IMPORT_ENABLED
RECIPE_IMPORT_INTERVAL_MINUTES
RECIPE_IMPORT_RUN_ON_START
RECIPE_INSTRUCTION_CORRECTION_ADMIN_ID
THEMEALDB_BASE_URL
```

## Running the Application

### Mobile Application

From `Mobile/mobile`:

```text
npm run start
npm run android
npm run ios
npm run web
```

The equivalent Expo commands documented by the project are:

```text
npx expo start
npx expo start --clear
npx expo start --ios
npx expo start --android
```

### Mobile Backend

From `Mobile/server`:

```text
npm run dev
```

For the normal Node.js start command:

```text
npm start
```

### Admin Dashboard

From `Dashboard`:

```text
npm run dev
```

### Dashboard Backend

From `Dashboard-Backend`:

```text
npm run dev
```

The backend's default source configuration uses port `3000` when no `PORT` value is supplied. Local environment configuration should be used to set the desired port and allowed frontend origin.

## Build and Validation

### Mobile Application

```text
cd Mobile/mobile
npm run lint
```

Platform builds are managed through the Expo project configuration and EAS profiles. Build credentials and service configuration are deployment-specific and must not be committed.

### Mobile Backend

```text
cd Mobile/server
npm test
npm run test:vector-sync
```

The Mobile Backend package does not define a separate production build script; it runs through Node.js using `npm start`.

### Admin Dashboard

```text
cd Dashboard
npm run lint
npm run build
npm run preview
```

### Dashboard Backend

```text
cd Dashboard-Backend
npm run build
npm start
```

## Credits

This project was developed as a capstone thesis for **STI College Novaliches** under the Bachelor of Science in Computer Science program by:

- **Princess Joy M. Calo** (Project Manager) - Project planning, team coordination, documentation, and overall project management.
- **Sean Kenneth M. Damasco** (System Analyst) - System analysis, system design, architecture, and backend development.
- **Ryan Christopher M. De Guia** (Lead Developer) - Application development, coding, implementation, and AI integration.
- **Lorene N. Nietes** (Quality Assurance) - Software testing, quality assurance, and identification of system issues.

### Technologies Used

- **Mobile Application**: React Native, Expo
- **Admin Dashboard**: React, TypeScript, Vite
- **Backend**: Node.js, Express.js
- **Database**: PostgreSQL, Neon
- **AI and Recommendations**: Mistral AI, Mistral Embeddings, Pinecone
- **Voice Integration**: ElevenLabs
- **Cloud and Deployment**: Render, Vercel
- **External Services**: Google Authentication, Cloudinary, Resend, TheMealDB
- **Development Tools**: Visual Studio Code, Git, GitHub

## Project Information

This repository contains the consolidated source code and revised manuscript for the HAIN college thesis project. The manuscript title is **HAIN: A Smart Mobile Application for Community Recipe Sharing, Personalized Meal Planning, and Recommendation Using Mistral 7B Instruct Model**.

The study was prepared for the Information and Communications Technology Program of STI College Novaliches in partial fulfilment of the requirements for the degree of Bachelor of Science in Computer Science. The manuscript lists the date of completion as December 2026.

The repository preserves the separation between the mobile application, mobile backend, administrative dashboard, and dashboard backend while presenting them in one submission repository.

Before running any database migration, seed, automation, or deployment operation, review the relevant script and confirm the target environment. Never commit local environment files or credentials to the repository.

## Ownership, Rights, and Legal Notice

HAIN: A Smart Mobile Application for Community Recipe Sharing, Personalized Meal Planning, and Recommendation Using Mistral 7B Instruct Model is an original capstone thesis project developed by the student authors of STI College Novaliches.

The original project-specific source code, documentation, designs, and other materials created by the authors are their intellectual property, subject to applicable institutional policies and third-party licenses.

© 2026 HAIN Project Authors. All rights reserved.

Unauthorized reproduction, redistribution, modification, or commercial use of the authors' original project materials without proper authorization is prohibited, except where permitted for academic evaluation, research, or other applicable purposes.

Third-party libraries, frameworks, APIs, services, and other external resources used in this project remain the property of their respective owners and are subject to their own licenses and terms of service.

Access to this repository does not automatically grant ownership or unrestricted usage rights over the original project materials.
