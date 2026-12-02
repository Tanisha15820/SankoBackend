import bcrypt from "bcryptjs";
import { connectDB, sql } from "../config/db.js";

const VALID_STATUSES = ["Active", "Inactive"];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SALT_ROUNDS = 10;

const createServiceError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Format SQL row into a safe employee object (never expose password_hash or token_version)
const formatUserRecord = (row) => ({
  userId: row.user_id,
  employeeCode: row.employee_code,
  fullName: row.full_name,
  email: row.email,
  phoneNumber: row.phone_number,
  department: row.department,
  plant: row.plant,
  roleId: row.role_id,
  roleName: row.role_name,
  status: row.status,
  lastLoginAt: row.last_login_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const parsePositiveInt = (value, fieldLabel = "ID") => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw createServiceError(`Invalid ${fieldLabel}.`, 400);
  }
  return parsed;
};

const toNullableString = (value) => {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
};

// Verify that roleId exists in dbo.roles and return role metadata
const findRoleById = async (pool, roleId) => {
  const parsedRoleId = parsePositiveInt(roleId, "role ID");

  const result = await pool
    .request()
    .input("roleId", sql.Int, parsedRoleId)
    .query(`
      SELECT role_id, role_name, is_protected
      FROM dbo.roles
      WHERE role_id = @roleId
    `);

  if (result.recordset.length === 0) {
    throw createServiceError("Invalid role ID. Selected role does not exist.", 400);
  }

  return result.recordset[0];
};

const isProtectedAdminRole = (roleRow) =>
  Boolean(roleRow?.is_protected) || roleRow?.role_name === "Admin";

// Count active Admin accounts excluding a target user_id
const countOtherActiveAdmins = async (pool, excludedUserId) => {
  const result = await pool
    .request()
    .input("excludedUserId", sql.Int, excludedUserId)
    .query(`
      SELECT COUNT(*) AS activeAdminCount
      FROM dbo.users u
      INNER JOIN dbo.roles r
        ON u.role_id = r.role_id
      WHERE u.status = N'Active'
        AND (r.is_protected = 1 OR r.role_name = N'Admin')
        AND u.user_id <> @excludedUserId
    `);

  return result.recordset[0]?.activeAdminCount ?? 0;
};

// GET /api/users — list employees with optional search, role, and status filters
export const getAllUsers = async ({ search, role, roleId, status } = {}) => {
  const pool = await connectDB();
  const request = pool.request();
  const conditions = [];

  const cleanSearch = toNullableString(search);
  if (cleanSearch) {
    request.input("search", sql.NVarChar(120), `%${cleanSearch}%`);
    conditions.push(
      "(u.employee_code LIKE @search OR u.full_name LIKE @search OR u.email LIKE @search)"
    );
  }

  const cleanRole = toNullableString(role);
  if (cleanRole && cleanRole !== "All Roles") {
    request.input("roleName", sql.NVarChar(50), cleanRole);
    conditions.push("r.role_name = @roleName");
  }

  if (roleId !== undefined && roleId !== null && String(roleId).trim() !== "") {
    const parsedRoleId = parsePositiveInt(roleId, "role ID");
    request.input("roleId", sql.Int, parsedRoleId);
    conditions.push("u.role_id = @roleId");
  }

  const cleanStatus = toNullableString(status);
  if (cleanStatus && cleanStatus !== "All Status") {
    if (!VALID_STATUSES.includes(cleanStatus)) {
      throw createServiceError("Status filter must be Active or Inactive.", 400);
    }
    request.input("status", sql.NVarChar(20), cleanStatus);
    conditions.push("u.status = @status");
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const result = await request.query(`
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
      u.last_login_at,
      u.created_at,
      u.updated_at,
      r.role_name
    FROM dbo.users u
    INNER JOIN dbo.roles r
      ON u.role_id = r.role_id
    ${whereClause}
    ORDER BY u.created_at DESC, u.user_id DESC
  `);

  return result.recordset.map(formatUserRecord);
};

// GET /api/users/roles — fetch available roles for dropdowns
export const getAvailableRoles = async () => {
  const pool = await connectDB();

  const result = await pool.request().query(`
    SELECT
      role_id,
      role_name,
      description,
      is_default,
      is_protected
    FROM dbo.roles
    ORDER BY role_id ASC
  `);

  return result.recordset.map((row) => ({
    roleId: row.role_id,
    roleName: row.role_name,
    description: row.description,
    isDefault: Boolean(row.is_default),
    isProtected: Boolean(row.is_protected),
  }));
};

// GET /api/users/:id — fetch single employee by user_id
export const getUserById = async (userId) => {
  const parsedUserId = parsePositiveInt(userId, "user ID");
  const pool = await connectDB();

  const result = await pool
    .request()
    .input("userId", sql.Int, parsedUserId)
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
        u.last_login_at,
        u.created_at,
        u.updated_at,
        r.role_name
      FROM dbo.users u
      INNER JOIN dbo.roles r
        ON u.role_id = r.role_id
      WHERE u.user_id = @userId
    `);

  if (result.recordset.length === 0) {
    throw createServiceError("Employee not found.", 404);
  }

  return formatUserRecord(result.recordset[0]);
};

// POST /api/users — create a new employee
export const createUser = async (payload = {}) => {
  const cleanEmployeeCode = toNullableString(payload.employeeCode);
  const cleanFullName = toNullableString(payload.fullName);
  const cleanEmail = toNullableString(payload.email);
  const cleanPhone = toNullableString(payload.phoneNumber);
  const cleanDepartment = toNullableString(payload.department);
  const cleanPlant = toNullableString(payload.plant);
  const nextStatus = payload.status ? String(payload.status).trim() : "Active";
  const rawPassword = payload.password;

  if (!cleanEmployeeCode || !cleanFullName || payload.roleId === undefined || payload.roleId === null || rawPassword === undefined || rawPassword === null) {
    throw createServiceError(
      "Employee code, full name, roleId, and password are required.",
      400
    );
  }

  if (cleanEmployeeCode.length > 30) {
    throw createServiceError("Employee code cannot exceed 30 characters.", 400);
  }

  if (cleanFullName.length > 100) {
    throw createServiceError("Full name cannot exceed 100 characters.", 400);
  }

  if (typeof rawPassword !== "string" || rawPassword.length < 8 || !rawPassword.trim()) {
    throw createServiceError(
      "Password must be at least 8 characters long.",
      400
    );
  }

  if (!VALID_STATUSES.includes(nextStatus)) {
    throw createServiceError("Status must be Active or Inactive.", 400);
  }

  if (cleanEmail && !EMAIL_REGEX.test(cleanEmail)) {
    throw createServiceError("Please provide a valid email address.", 400);
  }

  const pool = await connectDB();
  const roleRow = await findRoleById(pool, payload.roleId);

  // Check duplicate employee_code
  const dupCode = await pool
    .request()
    .input("employeeCode", sql.NVarChar(30), cleanEmployeeCode)
    .query(`
      SELECT user_id
      FROM dbo.users
      WHERE employee_code = @employeeCode
    `);

  if (dupCode.recordset.length > 0) {
    throw createServiceError("Employee code already exists.", 409);
  }

  // Check duplicate non-null email
  if (cleanEmail) {
    const dupEmail = await pool
      .request()
      .input("email", sql.NVarChar(120), cleanEmail)
      .query(`
        SELECT user_id
        FROM dbo.users
        WHERE email = @email
      `);

    if (dupEmail.recordset.length > 0) {
      throw createServiceError("Email address is already in use.", 409);
    }
  }

  const passwordHash = await bcrypt.hash(rawPassword, SALT_ROUNDS);

  try {
    const insertResult = await pool
      .request()
      .input("employeeCode", sql.NVarChar(30), cleanEmployeeCode)
      .input("fullName", sql.NVarChar(100), cleanFullName)
      .input("email", sql.NVarChar(120), cleanEmail)
      .input("phoneNumber", sql.NVarChar(25), cleanPhone)
      .input("passwordHash", sql.NVarChar(255), passwordHash)
      .input("department", sql.NVarChar(80), cleanDepartment)
      .input("plant", sql.NVarChar(80), cleanPlant)
      .input("roleId", sql.Int, roleRow.role_id)
      .input("status", sql.NVarChar(20), nextStatus)
      .query(`
        INSERT INTO dbo.users (
          employee_code,
          full_name,
          email,
          phone_number,
          password_hash,
          department,
          plant,
          role_id,
          status
        )
        OUTPUT INSERTED.user_id
        VALUES (
          @employeeCode,
          @fullName,
          @email,
          @phoneNumber,
          @passwordHash,
          @department,
          @plant,
          @roleId,
          @status
        )
      `);

    const createdUserId = insertResult.recordset[0].user_id;
    return getUserById(createdUserId);
  } catch (dbError) {
    if (dbError.number === 2601 || dbError.number === 2627) {
      throw createServiceError(
        "Employee code or email address already exists.",
        409
      );
    }
    throw dbError;
  }
};

// PUT /api/users/:id — update employee profile, role, status, and optional password
export const updateUser = async (userId, payload = {}, actingUserId) => {
  const parsedUserId = parsePositiveInt(userId, "user ID");
  const pool = await connectDB();

  const existingResult = await pool
    .request()
    .input("userId", sql.Int, parsedUserId)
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
        r.is_protected
      FROM dbo.users u
      INNER JOIN dbo.roles r
        ON u.role_id = r.role_id
      WHERE u.user_id = @userId
    `);

  if (existingResult.recordset.length === 0) {
    throw createServiceError("Employee not found.", 404);
  }

  const existingUser = existingResult.recordset[0];

  const cleanFullName = toNullableString(payload.fullName);
  const cleanEmail = toNullableString(payload.email);
  const cleanPhone = toNullableString(payload.phoneNumber);
  const cleanDepartment =
    payload.department !== undefined
      ? toNullableString(payload.department)
      : existingUser.department;
  const cleanPlant =
    payload.plant !== undefined
      ? toNullableString(payload.plant)
      : existingUser.plant;
  const nextStatus = payload.status
    ? String(payload.status).trim()
    : existingUser.status;

  if (!cleanFullName || payload.roleId === undefined || payload.roleId === null) {
    throw createServiceError("Full name and roleId are required.", 400);
  }

  if (cleanFullName.length > 100) {
    throw createServiceError("Full name cannot exceed 100 characters.", 400);
  }

  if (!VALID_STATUSES.includes(nextStatus)) {
    throw createServiceError("Status must be Active or Inactive.", 400);
  }

  if (cleanEmail && !EMAIL_REGEX.test(cleanEmail)) {
    throw createServiceError("Please provide a valid email address.", 400);
  }

  const targetRole = await findRoleById(pool, payload.roleId);

  // Prevent logged-in Admin from deactivating their own account
  if (Number(actingUserId) === parsedUserId && nextStatus === "Inactive") {
    throw createServiceError(
      "You cannot deactivate your own currently logged-in account.",
      400
    );
  }

  // Prevent demotion or deactivation of the last active Admin
  const wasActiveAdmin =
    existingUser.status === "Active" && isProtectedAdminRole(existingUser);
  const willRemainActiveAdmin =
    nextStatus === "Active" && isProtectedAdminRole(targetRole);

  if (wasActiveAdmin && !willRemainActiveAdmin) {
    const otherAdmins = await countOtherActiveAdmins(pool, parsedUserId);
    if (otherAdmins === 0) {
      throw createServiceError(
        "Cannot deactivate or demote the last active Admin account.",
        400
      );
    }
  }

  // Check duplicate non-null email excluding the current user
  if (cleanEmail) {
    const dupEmail = await pool
      .request()
      .input("email", sql.NVarChar(120), cleanEmail)
      .input("userId", sql.Int, parsedUserId)
      .query(`
        SELECT user_id
        FROM dbo.users
        WHERE email = @email
          AND user_id <> @userId
      `);

    if (dupEmail.recordset.length > 0) {
      throw createServiceError("Email address is already in use.", 409);
    }
  }

  // Optional password update
  const rawPassword = payload.password;
  const hasNewPassword =
    typeof rawPassword === "string" && rawPassword.length > 0;

  let newPasswordHash = null;
  if (hasNewPassword) {
    if (rawPassword.length < 8 || !rawPassword.trim()) {
      throw createServiceError(
        "Password must be at least 8 characters long.",
        400
      );
    }
    newPasswordHash = await bcrypt.hash(rawPassword, SALT_ROUNDS);
  }

  const roleChanged = Number(existingUser.role_id) !== Number(targetRole.role_id);
  const statusChanged = existingUser.status !== nextStatus;
  const tokenIncrement = roleChanged || statusChanged || hasNewPassword ? 1 : 0;

  try {
    const updateRequest = pool
      .request()
      .input("userId", sql.Int, parsedUserId)
      .input("fullName", sql.NVarChar(100), cleanFullName)
      .input("email", sql.NVarChar(120), cleanEmail)
      .input("phoneNumber", sql.NVarChar(25), cleanPhone)
      .input("department", sql.NVarChar(80), cleanDepartment)
      .input("plant", sql.NVarChar(80), cleanPlant)
      .input("roleId", sql.Int, targetRole.role_id)
      .input("status", sql.NVarChar(20), nextStatus)
      .input("tokenIncrement", sql.Int, tokenIncrement);

    if (hasNewPassword) {
      updateRequest.input("passwordHash", sql.NVarChar(255), newPasswordHash);
      await updateRequest.query(`
        UPDATE dbo.users
        SET full_name = @fullName,
            email = @email,
            phone_number = @phoneNumber,
            department = @department,
            plant = @plant,
            role_id = @roleId,
            status = @status,
            password_hash = @passwordHash,
            token_version = token_version + @tokenIncrement,
            updated_at = SYSDATETIME()
        WHERE user_id = @userId
      `);
    } else {
      await updateRequest.query(`
        UPDATE dbo.users
        SET full_name = @fullName,
            email = @email,
            phone_number = @phoneNumber,
            department = @department,
            plant = @plant,
            role_id = @roleId,
            status = @status,
            token_version = token_version + @tokenIncrement,
            updated_at = SYSDATETIME()
        WHERE user_id = @userId
      `);
    }

    return getUserById(parsedUserId);
  } catch (dbError) {
    if (dbError.number === 2601 || dbError.number === 2627) {
      throw createServiceError("Email address is already in use.", 409);
    }
    throw dbError;
  }
};

// PATCH /api/users/:id/status — activate or deactivate an employee account
export const updateUserStatus = async (userId, status, actingUserId) => {
  const parsedUserId = parsePositiveInt(userId, "user ID");
  const nextStatus = status ? String(status).trim() : "";

  if (!VALID_STATUSES.includes(nextStatus)) {
    throw createServiceError("Status must be Active or Inactive.", 400);
  }

  const pool = await connectDB();

  const existingResult = await pool
    .request()
    .input("userId", sql.Int, parsedUserId)
    .query(`
      SELECT
        u.user_id,
        u.status,
        r.role_name,
        r.is_protected
      FROM dbo.users u
      INNER JOIN dbo.roles r
        ON u.role_id = r.role_id
      WHERE u.user_id = @userId
    `);

  if (existingResult.recordset.length === 0) {
    throw createServiceError("Employee not found.", 404);
  }

  const existingUser = existingResult.recordset[0];

  // Prevent logged-in Admin from deactivating their own account
  if (Number(actingUserId) === parsedUserId && nextStatus === "Inactive") {
    throw createServiceError(
      "You cannot deactivate your own currently logged-in account.",
      400
    );
  }

  // Prevent deactivating the last active Admin
  if (
    existingUser.status === "Active" &&
    isProtectedAdminRole(existingUser) &&
    nextStatus === "Inactive"
  ) {
    const otherAdmins = await countOtherActiveAdmins(pool, parsedUserId);
    if (otherAdmins === 0) {
      throw createServiceError(
        "Cannot deactivate or demote the last active Admin account.",
        400
      );
    }
  }

  const tokenIncrement = nextStatus === "Inactive" ? 1 : 0;

  await pool
    .request()
    .input("userId", sql.Int, parsedUserId)
    .input("status", sql.NVarChar(20), nextStatus)
    .input("tokenIncrement", sql.Int, tokenIncrement)
    .query(`
      UPDATE dbo.users
      SET status = @status,
          token_version = token_version + @tokenIncrement,
          updated_at = SYSDATETIME()
      WHERE user_id = @userId
    `);

  return getUserById(parsedUserId);
};
