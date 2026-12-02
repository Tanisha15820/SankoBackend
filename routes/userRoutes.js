import { Router } from "express";
import {
  addUser,
  changeUserStatus,
  editUser,
  getUser,
  listUserRoles,
  listUsers,
} from "../controllers/userController.js";
import { authenticateToken } from "../middleware/authenticateToken.js";
import { requirePermission } from "../middleware/requirePermission.js";

const router = Router();

// All User Management endpoints require JWT authentication + admin.manage_users permission
router.use(authenticateToken, requirePermission("admin.manage_users"));

router.get("/", listUsers);
router.get("/roles", listUserRoles);
router.get("/:id", getUser);
router.post("/", addUser);
router.put("/:id", editUser);
router.patch("/:id/status", changeUserStatus);

export default router;
