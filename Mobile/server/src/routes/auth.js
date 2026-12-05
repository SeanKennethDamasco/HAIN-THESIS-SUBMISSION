import express from "express";
import { authMiddleware } from "../middleware/auth.js";
import {
  signupRateLimitByIp,
  loginRateLimitByIp,
  loginRateLimitByEmail,
  forgotPasswordRateLimitByIp,
  forgotPasswordCooldownByEmail,
  resendVerificationRateLimitByUser,
  resendVerificationCooldownByUser,
  verifyEmailRateLimitByUser,
  resetPasswordRateLimitByIp,
  refreshRateLimitByIp,
  signup,
  verifySignupEmail,
  resendSignupVerification,
  login,
  googleSignIn,
  checkGoogleAccount,
  completeProfile,
  changePassword,
  getMe,
  deleteAccount,
  cancelDeletion,
  verifyEmail,
  resendVerification,
  forgotPassword,
  refresh,
  logout,
  resetPassword,
  getLimits,
  updatePrivacySettings,
} from "../controllers/authController.js";

const router = express.Router();

router.post("/signup", signupRateLimitByIp, signup);
router.post("/verify-signup-email", verifySignupEmail);
router.post("/resend-signup-verification", resendSignupVerification);
router.post("/login", loginRateLimitByIp, loginRateLimitByEmail, login);
router.post("/google", loginRateLimitByIp, googleSignIn);
router.post("/google/check", loginRateLimitByIp, checkGoogleAccount);
router.post("/complete-profile", authMiddleware, completeProfile);
router.patch("/change-password", authMiddleware, changePassword);
router.get("/me", authMiddleware, getMe);
router.delete("/account", authMiddleware, deleteAccount);
router.post("/cancel-deletion", authMiddleware, cancelDeletion);
router.patch("/privacy", authMiddleware, updatePrivacySettings);
router.post("/verify-email", authMiddleware, verifyEmailRateLimitByUser, verifyEmail);
router.post("/resend-verification", authMiddleware, resendVerificationRateLimitByUser, resendVerificationCooldownByUser, resendVerification);
router.post("/forgot-password", forgotPasswordRateLimitByIp, forgotPasswordCooldownByEmail, forgotPassword);
router.post("/refresh", refreshRateLimitByIp, refresh);
router.post("/logout", logout);
router.post("/reset-password", resetPasswordRateLimitByIp, resetPassword);
router.get("/limits", authMiddleware, getLimits);

export default router;
