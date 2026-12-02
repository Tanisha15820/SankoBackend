import { connectDB, sql } from "../config/db.js";
import { loginUser } from "../services/authService.js";
import { generateToken } from "../utils/generateToken.js";

// Fetch current token_version internally for JWT signing without exposing it in responses
const getUserTokenVersion = async (userId) => {
  const pool = await connectDB();

  const result = await pool
    .request()
    .input("userId", sql.Int, userId)
    .query(`
      SELECT token_version
      FROM dbo.users
      WHERE user_id = @userId
    `);

  return result.recordset[0]?.token_version ?? 0;
};

// POST /api/auth/login
export const login = async (req, res) => {
  try {
    const { employeeCode, password, rememberMe = false } = req.body || {};

    if (!employeeCode?.trim() || !password) {
      return res.status(400).json({
        success: false,
        message: "Employee code and password are required.",
      });
    }

    // 1. Verify employee credentials and fetch user, role, and permissions
    const { user, role, permissions } = await loginUser(employeeCode, password);

    // 2. Read current token_version internally for session validation
    const tokenVersion = await getUserTokenVersion(user.userId);

    // 3. Generate JWT (8h normal login, 7d when rememberMe is true)
    const token = generateToken(
      {
        userId: user.userId,
        employeeCode: user.employeeCode,
        roleId: user.roleId,
        roleName: user.roleName,
        tokenVersion,
      },
      Boolean(rememberMe)
    );

    // 4. Return safe user details, role, permissions, and JWT
    return res.status(200).json({
      success: true,
      message: "Login successful.",
      token,
      user,
      role,
      permissions,
    });
  } catch (error) {
    const statusCode = error.statusCode || 500;
    const message = error.statusCode
      ? error.message
      : "An error occurred during login.";

    return res.status(statusCode).json({
      success: false,
      message,
    });
  }
};

// GET /api/auth/me
export const getMe = async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    return res.status(200).json({
      success: true,
      user: req.user,
      role: req.role,
      permissions: req.permissions,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve authenticated user profile.",
    });
  }
};

// POST /api/auth/logout
export const logout = async (req, res) => {
  try {
    const userId = req.user?.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const pool = await connectDB();

    // Increment token_version to immediately invalidate existing JWTs
    await pool
      .request()
      .input("userId", sql.Int, userId)
      .query(`
        UPDATE dbo.users
        SET token_version = token_version + 1,
            updated_at = SYSDATETIME()
        WHERE user_id = @userId
      `);

    return res.status(200).json({
      success: true,
      message: "Logged out successfully.",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "An error occurred during logout.",
    });
  }
};
