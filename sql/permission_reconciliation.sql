-- =============================================================================
-- Sanko Maintenance 4.0 — RBAC Permission Reconciliation Script (SankoDB)
-- File: SankoBackend/sql/permission_reconciliation.sql
--
-- Purpose:
--   1. Idempotently add 6 dedicated Machine Inspection & Breakdown Repair
--      permission keys to dbo.permissions (preserving all 33 existing keys).
--   2. Idempotently reconcile role-permission mappings in dbo.role_permissions
--      for Admin, Engineer, Technician, and Production Engineer.
--   3. Remove obsolete Engineer mapping for 'breakdowns.assign_engineer'
--      (Engineer assignment is now Admin-only).
--
-- Safety Guarantees:
--   - Does NOT create, alter, or drop any tables or columns.
--   - Does NOT delete any existing keys from dbo.permissions (retains
--     pm.reject_checklist and inventory.issue_return_tool).
--   - Resolves role_id dynamically from dbo.roles (no hardcoded role IDs).
--   - Fully idempotent: safe to run multiple times without creating duplicates.
--   - Wrapped in a transaction with XACT_ABORT ON and TRY/CATCH rollback.
--   - Verifies Admin's essential permissions remain intact before COMMIT.
-- =============================================================================

USE SankoDB;
GO

SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    -- =========================================================================
    -- Step 1: Dynamically resolve and validate the 4 default system roles
    -- =========================================================================
    DECLARE @AdminRoleId               INT;
    DECLARE @EngineerRoleId            INT;
    DECLARE @TechnicianRoleId          INT;
    DECLARE @ProductionEngineerRoleId  INT;

    SELECT @AdminRoleId              = role_id FROM dbo.roles WHERE role_name = N'Admin';
    SELECT @EngineerRoleId           = role_id FROM dbo.roles WHERE role_name = N'Engineer';
    SELECT @TechnicianRoleId         = role_id FROM dbo.roles WHERE role_name = N'Technician';
    SELECT @ProductionEngineerRoleId = role_id FROM dbo.roles WHERE role_name = N'Production Engineer';

    IF @AdminRoleId IS NULL
       OR @EngineerRoleId IS NULL
       OR @TechnicianRoleId IS NULL
       OR @ProductionEngineerRoleId IS NULL
    BEGIN
        THROW 50001, N'Permission reconciliation aborted: one or more expected roles (Admin, Engineer, Technician, Production Engineer) do not exist in dbo.roles.', 1;
    END;

    -- =========================================================================
    -- Step 2: Idempotently insert the 6 new permission keys into dbo.permissions
    --         (Existing 33 keys and their display_order 1..33 remain untouched)
    -- =========================================================================
    INSERT INTO dbo.permissions (permission_key, module_id, module_name, label, display_order)
    SELECT v.permission_key, v.module_id, v.module_name, v.label, v.display_order
    FROM (VALUES
        (N'breakdowns.update_repair',    N'machine-management', N'Machine Management', N'Update Breakdown Repair',                     34),
        (N'inspections.view',            N'machine-management', N'Machine Management', N'View Machine Inspection',                     35),
        (N'inspections.manage_schedule', N'machine-management', N'Machine Management', N'Manage Inspection Schedules',                 36),
        (N'inspections.fill_submit',     N'machine-management', N'Machine Management', N'Fill & Submit Machine Checksheet',            37),
        (N'inspections.engineer_review', N'machine-management', N'Machine Management', N'Review Machine Checksheet (Engineer)',        38),
        (N'inspections.admin_approve',   N'machine-management', N'Machine Management', N'Approve & Close Machine Checksheet (Admin)',  39)
    ) AS v (permission_key, module_id, module_name, label, display_order)
    WHERE NOT EXISTS (
        SELECT 1
        FROM dbo.permissions p
        WHERE p.permission_key = v.permission_key
    );

    -- =========================================================================
    -- Step 3: Validate that all target permission keys exist in dbo.permissions
    -- =========================================================================
    DECLARE @MissingKeyCount INT;

    SELECT @MissingKeyCount = COUNT(*)
    FROM (VALUES
        (N'dashboard.view'),
        (N'admin.manage_users'),
        (N'admin.manage_roles'),
        (N'breakdowns.report'),
        (N'breakdowns.assign_engineer'),
        (N'breakdowns.update_repair'),
        (N'inspections.view'),
        (N'inspections.manage_schedule'),
        (N'inspections.fill_submit'),
        (N'inspections.engineer_review'),
        (N'inspections.admin_approve')
    ) AS req (permission_key)
    WHERE NOT EXISTS (
        SELECT 1
        FROM dbo.permissions p
        WHERE p.permission_key = req.permission_key
    );

    IF @MissingKeyCount > 0
    BEGIN
        THROW 50002, N'Permission reconciliation aborted: one or more required permission keys are missing from dbo.permissions.', 1;
    END;

    -- =========================================================================
    -- Step 4: Idempotently add reconciled role-permission mappings
    --         (Preserves all other existing mappings across all roles)
    -- =========================================================================
    INSERT INTO dbo.role_permissions (role_id, permission_key)
    SELECT m.role_id, m.permission_key
    FROM (VALUES
        -- Admin (+5 mappings)
        (@AdminRoleId,              N'breakdowns.report'),
        (@AdminRoleId,              N'breakdowns.assign_engineer'),
        (@AdminRoleId,              N'inspections.view'),
        (@AdminRoleId,              N'inspections.manage_schedule'),
        (@AdminRoleId,              N'inspections.admin_approve'),

        -- Engineer (+4 mappings)
        (@EngineerRoleId,           N'breakdowns.update_repair'),
        (@EngineerRoleId,           N'inspections.view'),
        (@EngineerRoleId,           N'inspections.manage_schedule'),
        (@EngineerRoleId,           N'inspections.engineer_review'),

        -- Technician (+2 mappings)
        (@TechnicianRoleId,         N'inspections.view'),
        (@TechnicianRoleId,         N'inspections.fill_submit'),

        -- Production Engineer (+1 mapping)
        (@ProductionEngineerRoleId, N'inspections.view')
    ) AS m (role_id, permission_key)
    INNER JOIN dbo.permissions p
        ON p.permission_key = m.permission_key
    WHERE NOT EXISTS (
        SELECT 1
        FROM dbo.role_permissions rp
        WHERE rp.role_id = m.role_id
          AND rp.permission_key = m.permission_key
    );

    -- =========================================================================
    -- Step 5: Remove 'breakdowns.assign_engineer' from Engineer role only
    --         (Engineer assignment on breakdowns is restricted to Admin)
    -- =========================================================================
    DELETE FROM dbo.role_permissions
    WHERE role_id = @EngineerRoleId
      AND permission_key = N'breakdowns.assign_engineer';

    -- =========================================================================
    -- Step 6: Post-check — ensure Admin retains essential protected permissions
    -- =========================================================================
    DECLARE @MissingEssentialAdminPerms INT;

    SELECT @MissingEssentialAdminPerms = COUNT(*)
    FROM (VALUES
        (N'dashboard.view'),
        (N'admin.manage_users'),
        (N'admin.manage_roles')
    ) AS ess (permission_key)
    WHERE NOT EXISTS (
        SELECT 1
        FROM dbo.role_permissions rp
        WHERE rp.role_id = @AdminRoleId
          AND rp.permission_key = ess.permission_key
    );

    IF @MissingEssentialAdminPerms > 0
    BEGIN
        THROW 50003, N'Permission reconciliation aborted: Admin essential protected permissions check failed.', 1;
    END;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;

    THROW;
END CATCH;
GO
