import {
  createUser,
  getAllUsers,
  getAvailableRoles,
  getUserById,
  updateUser,
  updateUserStatus,
} from "../services/userService.js";

const handleControllerError = (res, error, fallbackMessage) => {
  const statusCode = error.statusCode || 500;
  const message = error.statusCode ? error.message : fallbackMessage;

  return res.status(statusCode).json({
    success: false,
    message,
  });
};

// GET /api/users
export const listUsers = async (req, res) => {
  try {
    const { search, role, roleId, status } = req.query || {};
    const users = await getAllUsers({ search, role, roleId, status });

    return res.status(200).json({
      success: true,
      count: users.length,
      users,
    });
  } catch (error) {
    return handleControllerError(res, error, "Failed to fetch employees.");
  }
};

// GET /api/users/roles
export const listUserRoles = async (req, res) => {
  try {
    const roles = await getAvailableRoles();

    return res.status(200).json({
      success: true,
      roles,
    });
  } catch (error) {
    return handleControllerError(res, error, "Failed to fetch roles.");
  }
};

// GET /api/users/:id
export const getUser = async (req, res) => {
  try {
    const user = await getUserById(req.params.id);

    return res.status(200).json({
      success: true,
      user,
    });
  } catch (error) {
    return handleControllerError(res, error, "Failed to fetch employee details.");
  }
};

// POST /api/users
export const addUser = async (req, res) => {
  try {
    const user = await createUser(req.body || {});

    return res.status(201).json({
      success: true,
      message: "Employee created successfully.",
      user,
    });
  } catch (error) {
    return handleControllerError(res, error, "Failed to create employee.");
  }
};

// PUT /api/users/:id
export const editUser = async (req, res) => {
  try {
    const user = await updateUser(req.params.id, req.body || {}, req.user?.userId);

    return res.status(200).json({
      success: true,
      message: "Employee updated successfully.",
      user,
    });
  } catch (error) {
    return handleControllerError(res, error, "Failed to update employee.");
  }
};

// PATCH /api/users/:id/status
export const changeUserStatus = async (req, res) => {
  try {
    const { status } = req.body || {};
    const user = await updateUserStatus(req.params.id, status, req.user?.userId);

    return res.status(200).json({
      success: true,
      message: `Employee account ${user.status === "Active" ? "activated" : "deactivated"} successfully.`,
      user,
    });
  } catch (error) {
    return handleControllerError(res, error, "Failed to update employee status.");
  }
};
