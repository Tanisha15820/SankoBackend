import { Router } from "express";
import {
  addRole,
  editRole,
  getRole,
  listPermissions,
  listRoles,
  removeRole,
} from "../controllers/roleController.js";
import { authenticateToken } from "../middleware/authenticateToken.js";
import { requirePermission } from "../middleware/requirePermission.js";

const router = Router();

// All Roles & Permissions endpoints require JWT authentication + admin.manage_roles permission
router.use(authenticateToken, requirePermission("admin.manage_roles"));

router.get("/", listRoles);
router.get("/permissions", listPermissions);
router.get("/:id", getRole);
router.post("/", addRole);
router.put("/:id", editRole);
router.delete("/:id", removeRole);

export default router;
