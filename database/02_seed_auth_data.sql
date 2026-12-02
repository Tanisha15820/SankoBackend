-- =============================================================================
-- Sanko Maintenance 4.0 — Phase 1: Authentication & RBAC Seed Data (SankoDB)
-- File: database/02_seed_auth_data.sql
-- Seeds (idempotent / duplicate-safe):
--   - 4 default roles (Admin, Engineer, Technician, Production Engineer)
--   - 33 canonical permission keys (Version 5 matrix)
--   - 66 role-permission assignments (Admin: 25, Engineer: 20, Tech: 12, Prod Eng: 9)
-- =============================================================================
USE SankoDB;
GO
SET NOCOUNT ON;
SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    -- =========================================================================
    -- 1. Seed 4 Default Roles (idempotent)
    -- =========================================================================
    INSERT INTO dbo.roles (role_name, description, is_default, is_protected)
    SELECT v.role_name, v.description, v.is_default, v.is_protected
    FROM (VALUES
        (N'Admin',               N'Complete administrative control across plant modules, failure reviews, breakdown/RCA closures, and user access.', 1, 1),
        (N'Engineer',            N'Manages machine breakdowns, submits RCA reports, schedules PMs, and oversees spare parts and tool inventory.',    1, 0),
        (N'Technician',          N'Executes assigned PM checklists, reports machine breakdowns, and performs self-service spare part & tool actions.', 1, 0),
        (N'Production Engineer', N'Plans and monitors shift production output, updates production data, and reports line breakdowns.',                1, 0)
    ) AS v (role_name, description, is_default, is_protected)
    WHERE NOT EXISTS (
        SELECT 1 FROM dbo.roles r WHERE r.role_name = v.role_name
    );

    -- =========================================================================
    -- 2. Seed Exact 33 Canonical Permission Keys (idempotent)
    -- =========================================================================
    INSERT INTO dbo.permissions (permission_key, module_id, module_name, label, display_order)
    SELECT v.permission_key, v.module_id, v.module_name, v.label, v.display_order
    FROM (VALUES
        -- Dashboard (1)
        (N'dashboard.view',             N'dashboard',              N'Dashboard',              N'View',                        1),

        -- Machine Management (8)
        (N'machines.view_status',       N'machine-management',     N'Machine Management',     N'View Machine Status',         2),
        (N'machines.add',               N'machine-management',     N'Machine Management',     N'Add Machine',                 3),
        (N'machines.edit',              N'machine-management',     N'Machine Management',     N'Edit Machine',                4),
        (N'breakdowns.view',            N'machine-management',     N'Machine Management',     N'View Breakdown',              5),
        (N'breakdowns.report',          N'machine-management',     N'Machine Management',     N'Report Breakdown',            6),
        (N'breakdowns.assign_engineer', N'machine-management',     N'Machine Management',     N'Assign Engineer',             7),
        (N'breakdowns.submit_rca',      N'machine-management',     N'Machine Management',     N'Submit RCA',                  8),
        (N'breakdowns.close',           N'machine-management',     N'Machine Management',     N'Close Breakdown',             9),

        -- Production (5)
        (N'production.view_plan',       N'production',             N'Production',             N'View Production Plan',       10),
        (N'production.create_plan',     N'production',             N'Production',             N'Create Production Plan',     11),
        (N'production.edit_plan',       N'production',             N'Production',             N'Edit Production Plan',       12),
        (N'production.view_monitoring', N'production',             N'Production',             N'View Production Monitoring', 13),
        (N'production.update_data',     N'production',             N'Production',             N'Update Production Data',     14),

        -- Preventive Maintenance (9)
        (N'pm.view_calendar',           N'preventive-maintenance', N'Preventive Maintenance', N'View PM Calendar',           15),
        (N'pm.schedule',                N'preventive-maintenance', N'Preventive Maintenance', N'Schedule PM',                16),
        (N'pm.edit_schedule',           N'preventive-maintenance', N'Preventive Maintenance', N'Edit PM Schedule',           17),
        (N'pm.fill_checklist',          N'preventive-maintenance', N'Preventive Maintenance', N'Fill PM Checklist',          18),
        (N'pm.submit_checklist',        N'preventive-maintenance', N'Preventive Maintenance', N'Submit PM Checklist',        19),
        (N'pm.review_checklist',        N'preventive-maintenance', N'Preventive Maintenance', N'Review PM Checklist',        20),
        (N'pm.approve_checklist',       N'preventive-maintenance', N'Preventive Maintenance', N'Approve PM Checklist',       21),
        (N'pm.reject_checklist',        N'preventive-maintenance', N'Preventive Maintenance', N'Reject / Return PM Checklist', 22),
        (N'pm.view_history',            N'preventive-maintenance', N'Preventive Maintenance', N'View PM History',            23),

        -- Inventory Management (8)
        (N'inventory.view_spare_parts',  N'inventory-management',  N'Inventory Management',   N'View Spare Parts',           24),
        (N'inventory.add_spare_parts',   N'inventory-management',  N'Inventory Management',   N'Add Spare Parts',            25),
        (N'inventory.edit_spare_parts',  N'inventory-management',  N'Inventory Management',   N'Edit Spare Parts',           26),
        (N'inventory.update_stock',      N'inventory-management',  N'Inventory Management',   N'Update Stock',               27),
        (N'inventory.view_tools',        N'inventory-management',  N'Inventory Management',   N'View Tool Management',       28),
        (N'inventory.add_tool',          N'inventory-management',  N'Inventory Management',   N'Add Tool',                   29),
        (N'inventory.edit_tool',         N'inventory-management',  N'Inventory Management',   N'Edit Tool',                  30),
        (N'inventory.issue_return_tool', N'inventory-management',  N'Inventory Management',   N'Issue / Return Tool',        31),

        -- Administration (2)
        (N'admin.manage_users',         N'administration',         N'Administration',         N'Manage Users',               32),
        (N'admin.manage_roles',         N'administration',         N'Administration',         N'Manage Roles & Permissions', 33)
    ) AS v (permission_key, module_id, module_name, label, display_order)
    WHERE NOT EXISTS (
        SELECT 1 FROM dbo.permissions p WHERE p.permission_key = v.permission_key
    );

    -- =========================================================================
    -- 3. Seed Exact 66 Role-Permission Assignments (25 + 20 + 12 + 9)
    -- =========================================================================
    INSERT INTO dbo.role_permissions (role_id, permission_key)
    SELECT r.role_id, m.permission_key
    FROM (VALUES
        -- ---------------------------------------------------------------------
        -- Admin (25 permissions: 1 + 5 + 5 + 4 + 8 + 2)
        -- ---------------------------------------------------------------------
        (N'Admin', N'dashboard.view'),
        (N'Admin', N'machines.view_status'),
        (N'Admin', N'machines.add'),
        (N'Admin', N'machines.edit'),
        (N'Admin', N'breakdowns.view'),
        (N'Admin', N'breakdowns.close'),
        (N'Admin', N'production.view_plan'),
        (N'Admin', N'production.create_plan'),
        (N'Admin', N'production.edit_plan'),
        (N'Admin', N'production.view_monitoring'),
        (N'Admin', N'production.update_data'),
        (N'Admin', N'pm.view_calendar'),
        (N'Admin', N'pm.review_checklist'),
        (N'Admin', N'pm.approve_checklist'),
        (N'Admin', N'pm.view_history'),
        (N'Admin', N'inventory.view_spare_parts'),
        (N'Admin', N'inventory.add_spare_parts'),
        (N'Admin', N'inventory.edit_spare_parts'),
        (N'Admin', N'inventory.update_stock'),
        (N'Admin', N'inventory.view_tools'),
        (N'Admin', N'inventory.add_tool'),
        (N'Admin', N'inventory.edit_tool'),
        (N'Admin', N'inventory.issue_return_tool'),
        (N'Admin', N'admin.manage_users'),
        (N'Admin', N'admin.manage_roles'),

        -- ---------------------------------------------------------------------
        -- Engineer (20 permissions: 1 + 6 + 1 + 4 + 8 + 0)
        -- ---------------------------------------------------------------------
        (N'Engineer', N'dashboard.view'),
        (N'Engineer', N'machines.view_status'),
        (N'Engineer', N'machines.add'),
        (N'Engineer', N'machines.edit'),
        (N'Engineer', N'breakdowns.view'),
        (N'Engineer', N'breakdowns.assign_engineer'),
        (N'Engineer', N'breakdowns.submit_rca'),
        (N'Engineer', N'production.view_monitoring'),
        (N'Engineer', N'pm.view_calendar'),
        (N'Engineer', N'pm.schedule'),
        (N'Engineer', N'pm.edit_schedule'),
        (N'Engineer', N'pm.view_history'),
        (N'Engineer', N'inventory.view_spare_parts'),
        (N'Engineer', N'inventory.add_spare_parts'),
        (N'Engineer', N'inventory.edit_spare_parts'),
        (N'Engineer', N'inventory.update_stock'),
        (N'Engineer', N'inventory.view_tools'),
        (N'Engineer', N'inventory.add_tool'),
        (N'Engineer', N'inventory.edit_tool'),
        (N'Engineer', N'inventory.issue_return_tool'),

        -- ---------------------------------------------------------------------
        -- Technician (12 permissions: 1 + 3 + 0 + 4 + 4 + 0)
        -- ---------------------------------------------------------------------
        (N'Technician', N'dashboard.view'),
        (N'Technician', N'machines.view_status'),
        (N'Technician', N'breakdowns.view'),
        (N'Technician', N'breakdowns.report'),
        (N'Technician', N'pm.view_calendar'),
        (N'Technician', N'pm.fill_checklist'),
        (N'Technician', N'pm.submit_checklist'),
        (N'Technician', N'pm.view_history'),
        (N'Technician', N'inventory.view_spare_parts'),
        (N'Technician', N'inventory.update_stock'),
        (N'Technician', N'inventory.view_tools'),
        (N'Technician', N'inventory.issue_return_tool'),

        -- ---------------------------------------------------------------------
        -- Production Engineer (9 permissions: 1 + 3 + 5 + 0 + 0 + 0)
        -- ---------------------------------------------------------------------
        (N'Production Engineer', N'dashboard.view'),
        (N'Production Engineer', N'machines.view_status'),
        (N'Production Engineer', N'breakdowns.view'),
        (N'Production Engineer', N'breakdowns.report'),
        (N'Production Engineer', N'production.view_plan'),
        (N'Production Engineer', N'production.create_plan'),
        (N'Production Engineer', N'production.edit_plan'),
        (N'Production Engineer', N'production.view_monitoring'),
        (N'Production Engineer', N'production.update_data')
    ) AS m (role_name, permission_key)
    INNER JOIN dbo.roles r
        ON r.role_name = m.role_name
    INNER JOIN dbo.permissions p
        ON p.permission_key = m.permission_key
    WHERE NOT EXISTS (
        SELECT 1
        FROM dbo.role_permissions rp
        WHERE rp.role_id = r.role_id
          AND rp.permission_key = m.permission_key
    );

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;

    THROW;
END CATCH;
