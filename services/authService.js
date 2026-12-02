import bcrypt from "bcryptjs";
import { connectDB, sql } from "../config/db.js";

const createAuthError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Fetch all permission keys assigned to a role
export const getPermissionsByRoleId = async (roleId) => {
  const pool = await connectDB();

  const result = await pool
    .request()
    .input("roleId", sql.Int, roleId)
    .query(`
      SELECT p.permission_key
      FROM dbo.role_permissions rp
      INNER JOIN dbo.permissions p
        ON rp.permission_key = p.permission_key
      WHERE rp.role_id = @roleId
      ORDER BY p.display_order ASC
    `);

  return result.recordset.map((row) => row.permission_key);
};

// Build a safe user object without sensitive columns (never expose password_hash or token_version)
const formatSafeUser = (row) => ({
  userId: row.user_id,
  employeeCode: row.employee_code,
  fullName: row.full_name,
  email: row.email,
  phoneNumber: row.phone_number,
  department: row.department,
  plant: row.plant,
  status: row.status,
  roleId: row.role_id,
  roleName: row.role_name,
});

// Verify employee credentials and return user details, role info, and permissions
export const loginUser = async (employeeCode, password) => {
  const cleanCode = employeeCode?.trim();

  if (!cleanCode || !password) {
    throw createAuthError("Employee code and password are required.", 400);
  }

  const pool = await connectDB();

  // 1. Find user by employee_code and join assigned role
  const userResult = await pool
    .request()
    .input("employeeCode", sql.NVarChar(30), cleanCode)
    .query(`
      SELECT
        u.user_id,
        u.employee_code,
        u.full_name,
        u.email,
        u.phone_number,
        u.password_hash,
        u.department,
        u.plant,
        u.role_id,
        u.status,
        r.role_name,
        r.description AS role_description
      FROM dbo.users u
      INNER JOIN dbo.roles r
        ON u.role_id = r.role_id
      WHERE u.employee_code = @employeeCode
    `);

  if (userResult.recordset.length === 0) {
    throw createAuthError("Invalid Employee ID or password.", 401);
  }

  const userRow = userResult.recordset[0];

  // 2. Verify entered password against bcrypt hash
  const isPasswordValid = await bcrypt.compare(password, userRow.password_hash);
  if (!isPasswordValid) {
    throw createAuthError("Invalid Employee ID or password.", 401);
  }

  // 3. Reject login if user status is not Active
  if (userRow.status !== "Active") {
    throw createAuthError(
      "Your account is inactive. Please contact the Administrator.",
      403
    );
  }

  // 4. Record latest login timestamp
  await pool
    .request()
    .input("userId", sql.Int, userRow.user_id)
    .query(`
      UPDATE dbo.users
      SET last_login_at = SYSDATETIME()
      WHERE user_id = @userId
    `);

  // 5. Fetch assigned permissions for the user's role
  const permissions = await getPermissionsByRoleId(userRow.role_id);

  return {
    user: formatSafeUser(userRow),
    role: {
      roleId: userRow.role_id,
      roleName: userRow.role_name,
      description: userRow.role_description,
    },
    permissions,
  };
};

// Fetch active user profile, role info, and permissions by user_id
export const getUserProfileById = async (userId) => {
  const pool = await connectDB();

  const userResult = await pool
    .request()
    .input("userId", sql.Int, userId)
    .query(`
      SELECT
        u.user_id,
        u.employee_code,
        u.full_name,
        u.email,
        u.phone_number,
        u.department,
        u.plant,
        u.role_id,
        u.status,
        r.role_name,
        r.description AS role_description
      FROM dbo.users u
      INNER JOIN dbo.roles r
        ON u.role_id = r.role_id
      WHERE u.user_id = @userId
    `);

  if (userResult.recordset.length === 0) {
    throw createAuthError("User account not found.", 404);
  }

  const userRow = userResult.recordset[0];

  if (userRow.status !== "Active") {
    throw createAuthError(
      "Your account is inactive. Please contact the Administrator.",
      403
    );
  }

  const permissions = await getPermissionsByRoleId(userRow.role_id);

  return {
    user: formatSafeUser(userRow),
    role: {
      roleId: userRow.role_id,
      roleName: userRow.role_name,
      description: userRow.role_description,
    },
    permissions,
  };
};
