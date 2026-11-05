# Account Banning and Suspension Implementation Summary

## Overview
This implementation addresses the security gap identified in the mobile backend where JWT access tokens remain valid after an account is banned or suspended, allowing continued access to protected endpoints.

## Changes Made

### 1. Database Schema Updates (`server/src/controllers/authController.js`)
Added new columns to the `users` table:
- `account_status` (TEXT) - Enum: 'active', 'banned', 'suspended' (default: 'active')
- `banned_at` (TIMESTAMPTZ) - When the account was banned
- `suspended_at` (TIMESTAMPTZ) - When the account was suspended
- `ban_reason` (TEXT) - Reason for the ban
- `suspension_reason` (TEXT) - Reason for the suspension

### 2. JWT Middleware Updates (`server/src/middleware/auth.js`)
- Changed from synchronous to asynchronous function
- Added database query to fetch user account status on every protected request
- Added checks for:
  - `is_active === false` - Account deactivated
  - `account_status === 'banned'` - Account banned
  - `account_status === 'suspended'` - Account suspended
- Added exception paths that skip account status check:
  - `/auth/recover` - Account recovery
  - `/auth/appeal` - Ban appeal
  - `/auth/data-request` - Data rights requests
  - `/auth/account` - Account deletion
- Improved error handling for JWT verification

### 3. Refresh Token Endpoint Updates (`server/src/controllers/authController.js`)
- Updated the `refresh` function to check account status before issuing new tokens
- Added checks for:
  - `is_active === false` - Reject and revoke all refresh tokens
  - `account_status === 'banned'` - Reject and revoke all refresh tokens
  - `account_status === 'suspended'` - Reject and revoke all refresh tokens
- Returns appropriate 403 error messages with timestamps

### 4. Admin API Endpoints (`server/src/routes/admin.js`)
Added new endpoints for managing user account status:

#### POST `/admin/users/:userId/ban`
- Bans a user account
- Requires admin authentication
- Parameters: `{ reason: string }`
- Sets `account_status = 'banned'`, `banned_at = NOW()`, `ban_reason`
- Revokes all refresh tokens for the user
- Sends notification to the user

#### POST `/admin/users/:userId/suspend`
- Suspends a user account
- Requires admin authentication
- Parameters: `{ reason: string, durationDays?: number }`
- Sets `account_status = 'suspended'`, `suspended_at = NOW()`, `suspension_reason`
- Revokes all refresh tokens for the user
- Sends notification to the user

#### POST `/admin/users/:userId/unsuspend`
- Unsuspends a user account
- Requires admin authentication
- Sets `account_status = 'active'`, clears `suspended_at` and `suspension_reason`
- Sends notification to the user

#### POST `/admin/users/:userId/unban`
- Unbans a user account
- Requires admin authentication
- Sets `account_status = 'active'`, clears `banned_at` and `ban_reason`
- Sends notification to the user

#### GET `/admin/users/:userId`
- Gets user account details including status
- Requires admin authentication

#### GET `/admin/users`
- Lists users with filtering by account status
- Parameters: `status` (all, active, banned, suspended), `limit`, `offset`
- Requires admin authentication

### 5. Notification Service Updates (`server/src/services/notificationService.js`)
- Added `ADMIN_ACTION` notification type to `NotificationType` enum
- Added case for `ADMIN_ACTION` in `notificationCategory` function (returns "account")

### 6. Exported Utility Function (`server/src/controllers/authController.js`)
- Exported `hashRefreshToken` function for use in tests

### 7. Test Suite (`server/test/authBanning.test.js`)
Created comprehensive test suite covering:
- JWT Middleware Account Status Check
  - Allow access for active users
  - Block access for banned users
  - Block access for suspended users
  - Block access for deactivated users
  - Allow access to exception paths for banned users
  - Handle invalid token
  - Handle missing token
  - Handle wrong token type
  - Handle expired JWT
  - Handle missing user in database

- Refresh Token Endpoint Account Status Check
  - Allow refresh for active users
  - Block refresh for banned users
  - Block refresh for suspended users
  - Block refresh for deactivated users
  - Handle invalid refresh token
  - Handle missing refresh token

- Login with Banned/Suspended Account
  - Block login for banned users
  - Verify login behavior for suspended users

- Database Schema Verification
  - Verify all new columns exist
  - Verify constraint for account_status enum

- Edge Cases
  - Database errors
  - Expired JWT tokens
  - Missing users

## Security Improvements

### Before
- JWT tokens were validated for signature and expiration
- Token type was checked (access vs refresh)
- No account status verification
- **Security Gap**: Banned/suspended users could still use valid tokens to access protected endpoints

### After
- JWT tokens are validated for signature and expiration
- Token type is checked
- **Account status is verified on every protected request**
- **Refresh tokens check account status before issuing new access tokens**
- Banned/suspended users are immediately blocked from all protected endpoints
- All refresh tokens for banned/suspended accounts are revoked
- Exception paths allow for recovery, appeals, and data rights access

## Backward Compatibility

- Existing users without `account_status` will have default value 'active'
- The `is_active` column continues to work as before
- Existing JWT tokens continue to work until they expire
- No breaking changes to existing API contracts

## Usage Examples

### Admin: Ban a User
```bash
POST /admin/users/123e4567-e89b-12d3-a456-426614174000/ban
Content-Type: application/json
Authorization: Bearer <admin_token>

{
  "reason": "Violating community guidelines"
}

Response:
{
  "message": "User banned successfully.",
  "userId": "123e4567-e89b-12d3-a456-426614174000",
  "email": "user@example.com",
  "displayName": "John Doe"
}
```

### User: Attempt to Access Protected Endpoint After Ban
```bash
GET /api/posts
Authorization: Bearer <valid_jwt_token>

Response:
{
  "error": "Account is banned.",
  "bannedAt": "2026-10-23T10:00:00.000Z"
}
```

### User: Attempt to Refresh Token After Ban
```bash
POST /auth/refresh
Content-Type: application/json

{
  "refreshToken": "valid_refresh_token"
}

Response:
{
  "error": "Account is banned.",
  "bannedAt": "2026-10-23T10:00:00.000Z"
}
```

## Testing

Run the test suite:
```bash
npm test -- server/test/authBanning.test.js
```

## Notes

1. The implementation uses PostgreSQL for database operations
2. All timestamps use the Asia/Manila timezone for consistency with the rest of the application
3. Notifications are sent to users when their account status changes
4. Exception paths allow users to recover their accounts, appeal bans, or request data even when banned
5. The implementation follows the principle of least privilege - banned/suspended users have minimal access
