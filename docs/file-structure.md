# Hain — Project File Structure

```
Hain/
├── .github/
│   ├── workflows/
│   │   ├── mobile-ci.yml
│   │   ├── pr-checks.yml
│   │   ├── release.yml
│   │   └── server-ci.yml
│   ├── cliff.toml
│   └── labeler.yml
│
├── docs/
│   ├── privacy-policy/
│   │   ├── deleteUrl/
│   │   │   └── index.html
│   │   ├── index.html
│   │   ├── terms.html
│   │   └── logo.png
│   ├── CI-CD.md
│   ├── file-structure.md         ← this file
│   └── upload_cert.der
│
├── mobile/                        # React Native (Expo) app
│   ├── src/
│   │   ├── api/                   # API clients
│   │   │   ├── client.ts          # Axios instance with auth interceptor
│   │   │   ├── aiAssistantApi.ts
│   │   │   ├── authApi.ts
│   │   │   ├── feedApi.ts
│   │   │   ├── mealPlanApi.ts
│   │   │   ├── pantryApi.ts
│   │   │   ├── recipesApi.ts
│   │   │   └── uploadApi.ts
│   │   │
│   │   ├── components/            # Shared components
│   │   │   ├── layout/
│   │   │   │   ├── Container.tsx
│   │   │   │   ├── Header.tsx
│   │   │   │   └── index.ts
│   │   │   ├── recipe/
│   │   │   │   ├── IngredientList.tsx
│   │   │   │   ├── InstructionsList.tsx
│   │   │   │   ├── RecipeCard.tsx
│   │   │   │   └── index.ts
│   │   │   ├── ui/
│   │   │   │   ├── Button.tsx
│   │   │   │   ├── Card.tsx
│   │   │   │   ├── Input.tsx
│   │   │   │   └── index.ts
│   │   │   └── CustomTabBar.tsx   # Bottom tab bar
│   │   │
│   │   ├── hooks/
│   │   │   ├── useAuth.ts
│   │   │   ├── useNotifications.ts
│   │   │   └── useOfflineSync.ts
│   │   │
│   │   ├── navigation/
│   │   │   ├── types.ts           # All navigator param list types
│   │   │   ├── RootNavigator.tsx  # Root stack (Splash → Auth → Main)
│   │   │   ├── AuthNavigator.tsx  # Login / Register
│   │   │   ├── AccountSetupNavigator.tsx
│   │   │   └── MainNavigator.tsx  # Bottom tabs + Profile stack
│   │   │
│   │   ├── screens/
│   │   │   ├── AccountSetup/
│   │   │   │   ├── AccountSetupScreen.tsx
│   │   │   │   ├── CompleteProfileScreen.tsx
│   │   │   │   ├── FoodPreferencesScreen.tsx
│   │   │   │   ├── SelectLanguageScreen.tsx
│   │   │   │   ├── SetupProfileScreen.tsx
│   │   │   │   ├── TellAboutYourselfScreen.tsx
│   │   │   │   └── YourInterestsScreen.tsx
│   │   │   ├── Add/
│   │   │   │   └── AddScreen.tsx
│   │   │   ├── AI/
│   │   │   │   └── CookingAssistantScreen.tsx
│   │   │   ├── Auth/
│   │   │   │   ├── LoginScreen.tsx
│   │   │   │   ├── RegisterScreen.tsx
│   │   │   │   ├── ImprovedLoginScreen.tsx    # newer version
│   │   │   │   └── ImprovedRegisterScreen.tsx # newer version
│   │   │   ├── Grocery/
│   │   │   │   ├── GroceryListScreen.tsx
│   │   │   │   └── EditGroceryItemScreen.tsx
│   │   │   ├── Home/
│   │   │   │   ├── FeedScreen.tsx
│   │   │   │   └── HomeScreen.tsx
│   │   │   ├── MealPlan/
│   │   │   │   ├── MealPlanScreen.tsx         # Main meal plan tab screen
│   │   │   │   └── GenerateMealPlanScreen.tsx # Placeholder, not yet used
│   │   │   ├── Onboarding/
│   │   │   │   ├── OnboardingScreen.tsx
│   │   │   │   └── SplashScreen.tsx
│   │   │   ├── Pantry/
│   │   │   │   ├── PantryTabScreen.tsx        # Tab entry point
│   │   │   │   ├── PantryScreen.tsx
│   │   │   │   └── EditPantryItemScreen.tsx
│   │   │   ├── Profile/
│   │   │   │   ├── ProfileScreen.tsx
│   │   │   │   ├── SettingsScreen.tsx
│   │   │   │   ├── UpdateProfileScreen.tsx
│   │   │   │   ├── FoodPreference.tsx
│   │   │   │   ├── AccountProfileSettings.tsx
│   │   │   │   └── ChangePasswordScreen.tsx
│   │   │   └── Recipes/
│   │   │       ├── RecipeListScreen.tsx       # commented out in nav
│   │   │       ├── RecipeDetailScreen.tsx     # commented out in nav
│   │   │       └── NewRecipeScreen.tsx        # commented out in nav
│   │   │
│   │   ├── services/
│   │   │   └── notifications/
│   │   │       ├── expoNotifications.ts
│   │   │       └── notificationTypes.ts
│   │   │
│   │   ├── store/                 # Zustand stores
│   │   │   ├── authStore.ts
│   │   │   ├── fabStore.ts        # FAB (plus button) trigger state
│   │   │   ├── feedStore.ts
│   │   │   ├── mealPlanStore.ts
│   │   │   ├── pantryStore.ts
│   │   │   ├── profileSetupStore.ts
│   │   │   ├── recipesStore.ts
│   │   │   └── uiStore.ts
│   │   │
│   │   ├── theme/
│   │   │   ├── colors.ts
│   │   │   ├── tailwind.css
│   │   │   └── typography.ts
│   │   │
│   │   ├── types/
│   │   │   └── images.d.ts
│   │   │
│   │   └── utils/
│   │       ├── date.ts
│   │       ├── formatters.ts
│   │       └── validation.ts
│   │
│   ├── components/                # Legacy/Expo default components
│   │   ├── ui/
│   │   │   ├── icon-symbol.tsx
│   │   │   ├── icon-symbol.ios.tsx
│   │   │   └── collapsible.tsx
│   │   ├── external-link.tsx
│   │   ├── haptic-tab.tsx
│   │   ├── hello-wave.tsx
│   │   ├── parallax-scroll-view.tsx
│   │   ├── themed-text.tsx
│   │   ├── themed-view.tsx
│   │   └── WeekCalendar.tsx       # Week date picker for MealPlan
│   │
│   ├── assets/images/             # App images and icons
│   ├── constants/
│   │   └── theme.ts
│   ├── hooks/                     # Legacy Expo hooks
│   │   ├── use-color-scheme.ts
│   │   ├── use-color-scheme.web.ts
│   │   └── use-theme-color.ts
│   ├── scripts/
│   │   └── reset-project.js
│   ├── App.tsx                    # App entry point
│   ├── index.js
│   ├── app.json                   # Expo config
│   ├── eas.json                   # EAS Build config
│   ├── babel.config.js
│   ├── metro.config.js
│   ├── tailwind.config.js
│   ├── global.css
│   ├── tsconfig.json
│   └── GUIDE.md
│
└── server/                        # Node.js + Express backend
    ├── src/
    │   ├── config/
    │   │   └── cloudinary.js      # Cloudinary image upload config
    │   ├── middleware/
    │   │   ├── auth.js            # JWT auth middleware
    │   │   └── logger.js
    │   └── routes/
    │       ├── auth.js            # Register, login, profile
    │       ├── feed.js            # Posts, likes, comments, bookmarks
    │       ├── meals.js           # Browse recipes, AI suggest (RAG)
    │       ├── pantry.js          # User pantry CRUD
    │       └── upload.js          # Cloudinary upload
    ├── db.js                      # PostgreSQL connection pool (Neon)
    ├── server.js                  # Express app entry point
    ├── render.yaml                # Render.com deploy config
    ├── package.json
    └── .env                       # DB URL, JWT secret, API keys
```

---

## Navigation Flow

```
RootNavigator
├── Splash
├── Onboarding
├── Auth (AuthNavigator)
│   ├── Login
│   └── Register
├── AccountSetup (AccountSetupNavigator)
│   ├── SetupProfile → SelectLanguage → TellAboutYourself
│   └── YourInterests → FoodPreferences → CompleteProfile
├── Main (MainNavigator — Bottom Tabs)
│   ├── FeedTab       → FeedScreen
│   ├── RecipesTab    → PantryTabScreen
│   ├── AddTab        → AddScreen
│   ├── MealPlanTab   → MealPlanScreen
│   └── ProfileTab    → ProfileStack
│                         ├── Profile
│                         ├── Settings
│                         ├── Update
│                         ├── FoodPreference
│                         ├── AccountProfile
│                         └── ChangePassword
├── PantryItem
├── GroceryList       → GroceryListScreen
├── GroceryItem
├── GenerateMealPlan  → GenerateMealPlanScreen (placeholder)
├── CookingAssistant  → CookingAssistantScreen
└── RecipesTab
```

---

## Backend API Routes

| Method | Route | Description |
|--------|-------|-------------|
| POST | `/auth/register` | Register user |
| POST | `/auth/login` | Login |
| GET | `/auth/profile` | Get current user |
| PUT | `/auth/profile` | Update profile |
| GET | `/meals/browse` | Browse recipes |
| GET | `/meals/filters` | Get filter options |
| POST | `/meals/suggest` | AI meal suggestions (RAG + pantry) |
| GET | `/pantry` | Get user pantry |
| POST | `/pantry` | Add pantry item |
| PUT | `/pantry/:id` | Update pantry item |
| DELETE | `/pantry/:id` | Delete pantry item |
| GET | `/feed` | Get feed posts |
| POST | `/feed` | Create post |
| POST | `/feed/:id/like` | Like a post |
| POST | `/feed/:id/bookmark` | Bookmark a post |
| POST | `/upload` | Upload image to Cloudinary |

---

## Tech Stack

| Layer | Tech |
|-------|------|
| Mobile | React Native, Expo, TypeScript |
| Styling | NativeWind (Tailwind CSS) |
| State | Zustand |
| Navigation | React Navigation v6 |
| Backend | Node.js, Express |
| Database | PostgreSQL (Neon) — raw SQL, no ORM |
| Vector DB | Pinecone (recipe embeddings for AI search) |
| File Storage | Cloudinary |
| Auth | JWT |
| CI/CD | GitHub Actions, EAS Build, Render.com |
