import {
  createRole,
  deleteRole,
  getAllRoles,
  getPermissionCatalog,
  getRoleById,
  updateRole,
} from "../services/roleService.js";

const handleControllerError = (res, error, fallbackMessage) => {
  const statusCode = error.statusCode || 500;
  const message = error.statusCode ? error.message : fallbackMessage;

  return res.status(statusCode).json({
    success: false,
    message,
  });
};

// GET /api/roles
export const listRoles = async (req, res) => {
  try {
    const roles = await getAllRoles();

    return res.status(200).json({
      success: true,
      count: roles.length,
      roles,
    });
  } catch (error) {
    return handleControllerError(res, error, "Failed to fetch roles.");
  }
};

// GET /api/roles/permissions
export const listPermissions = async (req, res) => {
  try {
    const catalog = await getPermissionCatalog();

    return res.status(200).json({
      success: true,
      totalPermissions: catalog.totalPermissions,
      modules: catalog.modules,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Failed to fetch permission catalog."
    );
  }
};

// GET /api/roles/:id
export const getRole = async (req, res) => {
  try {
    const role = await getRoleById(req.params.id);

    return res.status(200).json({
      success: true,
      role,
    });
  } catch (error) {
    return handleControllerError(res, error, "Failed to fetch role details.");
  }
};

// POST /api/roles
export const addRole = async (req, res) => {
  try {
    const role = await createRole(req.body || {});

    return res.status(201).json({
      success: true,
      message: "Role created successfully.",
      role,
    });
  } catch (error) {
    return handleControllerError(res, error, "Failed to create role.");
  }
};

// PUT /api/roles/:id
export const editRole = async (req, res) => {
  try {
    const role = await updateRole(req.params.id, req.body || {});

    return res.status(200).json({
      success: true,
      message: "Role updated successfully.",
      role,
    });
  } catch (error) {
    return handleControllerError(res, error, "Failed to update role.");
  }
};

// DELETE /api/roles/:id
export const removeRole = async (req, res) => {
  try {
    const result = await deleteRole(req.params.id);

    return res.status(200).json({
      success: true,
      message: `Role "${result.roleName}" deleted successfully.`,
      deletedRoleId: result.deletedRoleId,
    });
  } catch (error) {
    return handleControllerError(res, error, "Failed to delete role.");
  }
};
