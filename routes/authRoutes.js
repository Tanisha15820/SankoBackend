import { Router } from "express";
import { login, getMe, logout } from "../controllers/authController.js";
import { authenticateToken } from "../middleware/authenticateToken.js";

const router = Router();

// Public route
router.post("/login", login);

// Protected routes (require valid JWT)
router.get("/me", authenticateToken, getMe);
router.post("/logout", authenticateToken, logout);

export default router;
