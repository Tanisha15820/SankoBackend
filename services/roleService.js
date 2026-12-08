import { connectDB, sql } from "../config/db.js";

const ESSENTIAL_ADMIN_PERMISSIONS = [
  "dashboard.view",
  "admin.manage_users",
  "admin.manage_roles",
];

const createServiceError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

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

const isProtectedRoleRow = (row) =>
  Boolean(row?.is_protected) || row?.role_name === "Admin";

const formatRoleRecord = (row, permissions = []) => ({
  roleId: row.role_id,
  roleName: row.role_name,
  description: row.description || "",
  isDefault: Boolean(row.is_default),
  isProtected: Boolean(row.is_protected),
  userCount: Number(row.user_count ?? 0),
  permissions,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

// Normalize and validate permission key array against dbo.permissions
const validatePermissionKeys = async (pool, rawPermissions) => {
  if (!Array.isArray(rawPermissions)) {
    throw createServiceError("Permissions must be provided as an array.", 400);
  }

  const normalized = [];
  const seen = new Set();
  for (const item of rawPermissions) {
    if (typeof item !== "string" || !item.trim()) {
      throw createServiceError(
        "Each permission key must be a non-empty string.",
        400
      );
    }
    const key = item.trim();
    if (!seen.has(key)) {
      seen.add(key);
      normalized.push(key);
    }
  }

  if (normalized.length === 0) {
    return [];
  }

  const validResult = await pool.request().query(`
    SELECT permission_key
    FROM dbo.permissions
  `);

  const validKeys = new Set(
    validResult.recordset.map((row) => row.permission_key)
  );
  const invalidKeys = normalized.filter((key) => !validKeys.has(key));

  if (invalidKeys.length > 0) {
    throw createServiceError(
      `Invalid permission key(s): ${invalidKeys.join(", ")}.`,
      400
    );
  }

  return normalized;
};

// GET /api/roles/permissions — return permission catalog grouped by module
export const getPermissionCatalog = async () => {
  const pool = await connectDB();

  const result = await pool.request().query(`
    SELECT
      permission_key,
      module_id,
      module_name,
      label,
      display_order
    FROM dbo.permissions
    ORDER BY display_order ASC, permission_key ASC
  `);

  const moduleMap = new Map();
  for (const row of result.recordset) {
    if (!moduleMap.has(row.module_id)) {
      moduleMap.set(row.module_id, {
        id: row.module_id,
        name: row.module_name,
        permissions: [],
      });
    }
    moduleMap.get(row.module_id).permissions.push({
      key: row.permission_key,
      label: row.label,
      displayOrder: row.display_order,
    });
  }

  return {
    totalPermissions: result.recordset.length,
    modules: Array.from(moduleMap.values()),
  };
};

// GET /api/roles — list all roles with actual permissions and assigned user counts
export const getAllRoles = async () => {
  const pool = await connectDB();

  const [rolesResult, mappingsResult] = await Promise.all([
    pool.request().query(`
      SELECT
        r.role_id,
        r.role_name,
        r.description,
        r.is_default,
        r.is_protected,
        r.created_at,
        r.updated_at,
        COUNT(u.user_id) AS user_count
      FROM dbo.roles r
      LEFT JOIN dbo.users u
        ON r.role_id = u.role_id
      GROUP BY
        r.role_id,
        r.role_name,
        r.description,
        r.is_default,
        r.is_protected,
        r.created_at,
        r.updated_at
      ORDER BY r.role_id ASC
    `),
    pool.request().query(`
      SELECT
        rp.role_id,
        rp.permission_key
      FROM dbo.role_permissions rp
      INNER JOIN dbo.permissions p
        ON rp.permission_key = p.permission_key
      ORDER BY rp.role_id ASC, p.display_order ASC
    `),
  ]);

  const permsByRoleId = new Map();
  for (const row of mappingsResult.recordset) {
    if (!permsByRoleId.has(row.role_id)) {
      permsByRoleId.set(row.role_id, []);
    }
    permsByRoleId.get(row.role_id).push(row.permission_key);
  }

  return rolesResult.recordset.map((row) =>
    formatRoleRecord(row, permsByRoleId.get(row.role_id) || [])
  );
};

// GET /api/roles/:id — fetch single role with permissions and assigned user count
export const getRoleById = async (roleId) => {
  const parsedRoleId = parsePositiveInt(roleId, "role ID");
  const pool = await connectDB();

  const [roleResult, permsResult] = await Promise.all([
    pool
      .request()
      .input("roleId", sql.Int, parsedRoleId)
      .query(`
        SELECT
          r.role_id,
          r.role_name,
          r.description,
          r.is_default,
          r.is_protected,
          r.created_at,
          r.updated_at,
          COUNT(u.user_id) AS user_count
        FROM dbo.roles r
        LEFT JOIN dbo.users u
          ON r.role_id = u.role_id
        WHERE r.role_id = @roleId
        GROUP BY
          r.role_id,
          r.role_name,
          r.description,
          r.is_default,
          r.is_protected,
          r.created_at,
          r.updated_at
      `),
    pool
      .request()
      .input("roleId", sql.Int, parsedRoleId)
      .query(`
        SELECT rp.permission_key
        FROM dbo.role_permissions rp
        INNER JOIN dbo.permissions p
          ON rp.permission_key = p.permission_key
        WHERE rp.role_id = @roleId
        ORDER BY p.display_order ASC
      `),
  ]);

  if (roleResult.recordset.length === 0) {
    throw createServiceError("Role not found.", 404);
  }

  const permissions = permsResult.recordset.map((row) => row.permission_key);
  return formatRoleRecord(roleResult.recordset[0], permissions);
};

// POST /api/roles — create a custom role with validated permissions inside a SQL transaction
export const createRole = async (payload = {}) => {
  const cleanRoleName = toNullableString(payload.roleName ?? payload.name);
  const cleanDescription = toNullableString(payload.description);
  const rawPermissions = payload.permissions ?? [];

  if (!cleanRoleName) {
    throw createServiceError("Role name is required.", 400);
  }

  if (cleanRoleName.length > 50) {
    throw createServiceError("Role name cannot exceed 50 characters.", 400);
  }

  if (cleanDescription && cleanDescription.length > 300) {
    throw createServiceError(
      "Role description cannot exceed 300 characters.",
      400
    );
  }

  const pool = await connectDB();
  const validatedPermissions = await validatePermissionKeys(pool, rawPermissions);

  // Check case-insensitive duplicate role name
  const dupCheck = await pool
    .request()
    .input("roleName", sql.NVarChar(50), cleanRoleName)
    .query(`
      SELECT role_id
      FROM dbo.roles
      WHERE LOWER(role_name) = LOWER(@roleName)
    `);

  if (dupCheck.recordset.length > 0) {
    throw createServiceError("A role with this name already exists.", 409);
  }

  const transaction = pool.transaction();
  let transactionStarted = false;

  try {
    await transaction.begin();
    transactionStarted = true;

    const insertRoleResult = await transaction
      .request()
      .input("roleName", sql.NVarChar(50), cleanRoleName)
      .input("description", sql.NVarChar(300), cleanDescription)
      .query(`
        INSERT INTO dbo.roles (
          role_name,
          description,
          is_default,
          is_protected
        )
        OUTPUT INSERTED.role_id
        VALUES (
          @roleName,
          @description,
          0,
          0
        )
      `);

    const createdRoleId = insertRoleResult.recordset[0].role_id;

    for (const permKey of validatedPermissions) {
      await transaction
        .request()
        .input("roleId", sql.Int, createdRoleId)
        .input("permissionKey", sql.NVarChar(80), permKey)
        .query(`
          INSERT INTO dbo.role_permissions (role_id, permission_key)
          VALUES (@roleId, @permissionKey)
        `);
    }

    await transaction.commit();
    transactionStarted = false;

    return getRoleById(createdRoleId);
  } catch (dbError) {
    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch {
        // Ignore rollback errors
      }
    }
    if (dbError.number === 2601 || dbError.number === 2627) {
      throw createServiceError("A role with this name already exists.", 409);
    }
    throw dbError;
  }
};

// PUT /api/roles/:id — update role metadata and permission mappings inside a SQL transaction
export const updateRole = async (roleId, payload = {}) => {
  const parsedRoleId = parsePositiveInt(roleId, "role ID");
  const pool = await connectDB();

  const existingResult = await pool
    .request()
    .input("roleId", sql.Int, parsedRoleId)
    .query(`
      SELECT
        role_id,
        role_name,
        description,
        is_default,
        is_protected
      FROM dbo.roles
      WHERE role_id = @roleId
    `);

  if (existingResult.recordset.length === 0) {
    throw createServiceError("Role not found.", 404);
  }

  const existing = existingResult.recordset[0];
  const isProtected = isProtectedRoleRow(existing);
  const isDefault = Boolean(existing.is_default);

  const hasNameUpdate =
    payload.roleName !== undefined || payload.name !== undefined;
  const nextRoleName = hasNameUpdate
    ? toNullableString(payload.roleName ?? payload.name)
    : existing.role_name;

  if (!nextRoleName) {
    throw createServiceError("Role name cannot be empty.", 400);
  }

  if (nextRoleName.length > 50) {
    throw createServiceError("Role name cannot exceed 50 characters.", 400);
  }

  if (
    (isProtected || isDefault) &&
    nextRoleName.toLowerCase() !== existing.role_name.toLowerCase()
  ) {
    throw createServiceError(
      "Default and protected system roles cannot be renamed.",
      403
    );
  }

  const nextDescription =
    payload.description !== undefined
      ? toNullableString(payload.description)
      : existing.description;

  if (nextDescription && nextDescription.length > 300) {
    throw createServiceError(
      "Role description cannot exceed 300 characters.",
      400
    );
  }

  // Check duplicate name on rename (custom roles only)
  if (nextRoleName.toLowerCase() !== existing.role_name.toLowerCase()) {
    const dupCheck = await pool
      .request()
      .input("roleName", sql.NVarChar(50), nextRoleName)
      .input("roleId", sql.Int, parsedRoleId)
      .query(`
        SELECT role_id
        FROM dbo.roles
        WHERE LOWER(role_name) = LOWER(@roleName)
          AND role_id <> @roleId
      `);

    if (dupCheck.recordset.length > 0) {
      throw createServiceError("A role with this name already exists.", 409);
    }
  }

  const hasPermissionsUpdate = payload.permissions !== undefined;
  let validatedPermissions = null;

  if (hasPermissionsUpdate) {
    validatedPermissions = await validatePermissionKeys(
      pool,
      payload.permissions
    );

    if (isProtected) {
      const missingEssential = ESSENTIAL_ADMIN_PERMISSIONS.filter(
        (key) => !validatedPermissions.includes(key)
      );
      if (missingEssential.length > 0) {
        throw createServiceError(
          `Cannot remove essential Admin permission(s): ${missingEssential.join(", ")}.`,
          403
        );
      }
    }
  }

  const transaction = pool.transaction();
  let transactionStarted = false;

  try {
    await transaction.begin();
    transactionStarted = true;

    await transaction
      .request()
      .input("roleId", sql.Int, parsedRoleId)
      .input("roleName", sql.NVarChar(50), nextRoleName)
      .input("description", sql.NVarChar(300), nextDescription)
      .query(`
        UPDATE dbo.roles
        SET
          role_name = @roleName,
          description = @description,
          updated_at = SYSDATETIME()
        WHERE role_id = @roleId
      `);

    if (hasPermissionsUpdate) {
      await transaction
        .request()
        .input("roleId", sql.Int, parsedRoleId)
        .query(`
          DELETE FROM dbo.role_permissions
          WHERE role_id = @roleId
        `);

      for (const permKey of validatedPermissions) {
        await transaction
          .request()
          .input("roleId", sql.Int, parsedRoleId)
          .input("permissionKey", sql.NVarChar(80), permKey)
          .query(`
            INSERT INTO dbo.role_permissions (role_id, permission_key)
            VALUES (@roleId, @permissionKey)
          `);
      }
    }

    await transaction.commit();
    transactionStarted = false;

    return getRoleById(parsedRoleId);
  } catch (dbError) {
    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch {
        // Ignore rollback errors
      }
    }
    if (dbError.number === 2601 || dbError.number === 2627) {
      throw createServiceError("A role with this name already exists.", 409);
    }
    throw dbError;
  }
};

// DELETE /api/roles/:id — delete eligible custom role (blocked if default, protected, or assigned to users)
export const deleteRole = async (roleId) => {
  const parsedRoleId = parsePositiveInt(roleId, "role ID");
  const pool = await connectDB();

  const existingResult = await pool
    .request()
    .input("roleId", sql.Int, parsedRoleId)
    .query(`
      SELECT
        r.role_id,
        r.role_name,
        r.is_default,
        r.is_protected,
        COUNT(u.user_id) AS user_count
      FROM dbo.roles r
      LEFT JOIN dbo.users u
        ON r.role_id = u.role_id
      WHERE r.role_id = @roleId
      GROUP BY
        r.role_id,
        r.role_name,
        r.is_default,
        r.is_protected
    `);

  if (existingResult.recordset.length === 0) {
    throw createServiceError("Role not found.", 404);
  }

  const existing = existingResult.recordset[0];

  if (isProtectedRoleRow(existing) || Boolean(existing.is_default)) {
    throw createServiceError(
      "Default and protected system roles cannot be deleted.",
      403
    );
  }

  const assignedCount = Number(existing.user_count ?? 0);
  if (assignedCount > 0) {
    throw createServiceError(
      `Cannot delete role "${existing.role_name}" because it is assigned to ${assignedCount} employee(s). Reassign those employees first.`,
      409
    );
  }

  try {
    await pool
      .request()
      .input("roleId", sql.Int, parsedRoleId)
      .query(`
        DELETE FROM dbo.roles
        WHERE role_id = @roleId
      `);

    return { deletedRoleId: parsedRoleId, roleName: existing.role_name };
  } catch (dbError) {
    // FK_users_role (ON DELETE NO ACTION) safety net for race conditions
    if (dbError.number === 547) {
      throw createServiceError(
        `Cannot delete role "${existing.role_name}" because it is currently assigned to one or more employees.`,
        409
      );
    }
    throw dbError;
  }
};
