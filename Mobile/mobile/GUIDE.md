# HAIN Mobile App - Setup Guide

A React Native mobile app built with Expo for Filipino meal planning.

## Prerequisites

Before you start, make sure you have the following installed on your machine:

### 1. Node.js (v18 or higher)

**macOS:**
```bash
# Using Homebrew
brew install node

# Or download from https://nodejs.org/
```

**Windows:**
- Download and install from https://nodejs.org/

**Verify installation:**
```bash
node --version
npm --version
```

### 2. Git

**macOS:**
```bash
brew install git
```

**Windows:**
- Download from https://git-scm.com/downloads

### 3. Expo Go App (for testing on your phone)

Download **Expo Go** from:
- iOS: App Store
- Android: Google Play Store

### 4. Code Editor (Recommended)

- [VS Code](https://code.visualstudio.com/) with extensions:
  - ES7+ React/Redux/React-Native snippets
  - Prettier
  - ESLint

---

## Setup Steps

### Step 1: Clone the Repository

```bash
git clone <repository-url>
cd mobile
```

### Step 2: Install Dependencies

```bash
npm install
```

This will install all required packages including:
- Expo SDK
- React Navigation
- NativeWind (TailwindCSS for React Native)
- Zustand (State Management)
- And more...

### Step 3: Start the Development Server

```bash
npx expo start
```

Or with cache cleared (recommended for first run):
```bash
npx expo start --clear
```

### Step 4: Run the App

After running `expo start`, you'll see a QR code in the terminal.

**On your phone:**
1. Open the **Expo Go** app
2. Scan the QR code
3. The app will load on your device

**On simulator/emulator:**
- Press `i` for iOS Simulator (macOS only, requires Xcode)
- Press `a` for Android Emulator (requires Android Studio)

---

## Project Structure

```
mobile/
├── App.tsx                 # Main app entry point
├── src/
│   ├── api/               # API service functions
│   ├── components/        # Reusable UI components
│   │   ├── ui/           # Basic UI components (Button, Input, Card)
│   │   ├── layout/       # Layout components (Header, Container)
│   │   └── recipe/       # Recipe-specific components
│   ├── navigation/        # Navigation configuration
│   ├── screens/           # App screens organized by feature
│   │   ├── Auth/         # Login, Register screens
│   │   ├── Onboarding/   # Onboarding flow
│   │   ├── Home/         # Home/Feed screen
│   │   ├── Recipes/      # Recipe screens
│   │   ├── MealPlan/     # Meal planning screens
│   │   └── Profile/      # User profile screens
│   ├── store/            # Zustand state stores
│   └── theme/            # Colors and styling
├── assets/               # Images, fonts, etc.
├── tailwind.config.js    # TailwindCSS configuration
├── babel.config.js       # Babel configuration
└── package.json          # Dependencies
```

---

## Common Commands

| Command | Description |
|---------|-------------|
| `npx expo start` | Start development server |
| `npx expo start --clear` | Start with cache cleared |
| `npx expo start --ios` | Start and open iOS simulator |
| `npx expo start --android` | Start and open Android emulator |
| `npm install` | Install dependencies |
| `npm run lint` | Run ESLint |

---

## Troubleshooting

### "Module not found" errors
```bash
rm -rf node_modules
npm install
npx expo start --clear
```

### Expo Go not connecting
- Make sure your phone and computer are on the same WiFi network
- Try using tunnel mode: `npx expo start --tunnel`

### Styles not applying (TailwindCSS/NativeWind)
```bash
npx expo start --clear
```

### Metro bundler issues
```bash
npx expo start --clear
```

---

## Tech Stack

- **Framework:** React Native with Expo SDK 54
- **Navigation:** React Navigation v7
- **Styling:** NativeWind (TailwindCSS)
- **State Management:** Zustand
- **HTTP Client:** Axios
- **Icons:** Expo Vector Icons (Ionicons)

---

## Brand Colors

| Color | Hex | Usage |
|-------|-----|-------|
| Primary (Dark Green) | `#194132` | Headers, buttons, tab bar |
| Secondary (Orange) | `#CD6C37` | Accents, CTAs, FAB |

---

## Git Workflow

**Important: Never push directly to `main` branch!**

### For Each Task/Feature:

**Step 1: Create a new branch**
```bash
# Make sure you're on main and it's up to date
git checkout main
git pull origin main

# Create your feature branch
git checkout -b feature/your-feature-name
```

Branch naming examples:
- `feature/login-screen`
- `feature/recipe-card`
- `fix/tab-bar-styling`
- `update/profile-page`

**Step 2: Work on your changes**
```bash
# Make your changes, then stage them
git add .

# Commit with a clear message
git commit -m "Add login screen UI"
```

**Step 3: Push your branch**
```bash
git push origin feature/your-feature-name
```

**Step 4: Create a Pull Request**
1. Go to the repository on GitHub
2. Click "Compare & pull request"
3. Add a description of your changes
4. Request review from a teammate
5. Wait for approval before merging

**Step 5: After PR is merged**
```bash
# Go back to main and pull the latest
git checkout main
git pull origin main

# Delete your old branch (optional)
git branch -d feature/your-feature-name
```

### Quick Reference

| Command | Description |
|---------|-------------|
| `git checkout -b branch-name` | Create and switch to new branch |
| `git status` | See changed files |
| `git add .` | Stage all changes |
| `git commit -m "message"` | Commit changes |
| `git push origin branch-name` | Push branch to GitHub |
| `git checkout main` | Switch to main branch |
| `git pull origin main` | Get latest from main |

### Handling Conflicts

If you get merge conflicts:
```bash
# Pull latest main into your branch
git checkout your-branch
git pull origin main

# Fix conflicts in your editor, then:
git add .
git commit -m "Resolve merge conflicts"
git push origin your-branch
```

---

## Need Help?

Contact the team lead or create an issue in the repository.
