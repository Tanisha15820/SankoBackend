-- =============================================================================
-- Sanko Maintenance 4.0 — Phase 1: Authentication & RBAC Schema (SankoDB)
-- File: database/01_create_auth_tables.sql
-- Tables (in dependency order):
--   1. dbo.roles
--   2. dbo.permissions
--   3. dbo.role_permissions
--   4. dbo.users
-- Note: `updated_at` defaults apply on INSERT; application UPDATE queries must
--       explicitly set `updated_at = SYSDATETIME()`.
-- =============================================================================
USE SankoDB;
GO
SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;

-- =============================================================================
-- 1. dbo.roles
-- =============================================================================
IF OBJECT_ID(N'dbo.roles', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.roles (
        role_id      INT IDENTITY(1,1) NOT NULL,
        role_name    NVARCHAR(50)      NOT NULL,
        description  NVARCHAR(300)     NULL,
        is_default   BIT               NOT NULL CONSTRAINT DF_roles_is_default   DEFAULT (0),
        is_protected BIT               NOT NULL CONSTRAINT DF_roles_is_protected DEFAULT (0),
        created_at   DATETIME2(0)      NOT NULL CONSTRAINT DF_roles_created_at   DEFAULT (SYSDATETIME()),
        updated_at   DATETIME2(0)      NOT NULL CONSTRAINT DF_roles_updated_at   DEFAULT (SYSDATETIME()),

        CONSTRAINT PK_roles           PRIMARY KEY CLUSTERED (role_id),
        CONSTRAINT UQ_roles_role_name UNIQUE NONCLUSTERED (role_name)
    );
END;

-- =============================================================================
-- 2. dbo.permissions (33 canonical permission keys)
-- =============================================================================
IF OBJECT_ID(N'dbo.permissions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.permissions (
        permission_key NVARCHAR(80)  NOT NULL,
        module_id      NVARCHAR(50)  NOT NULL,
        module_name    NVARCHAR(80)  NOT NULL,
        label          NVARCHAR(100) NOT NULL,
        display_order  INT           NOT NULL CONSTRAINT DF_permissions_display_order DEFAULT (0),

        CONSTRAINT PK_permissions PRIMARY KEY CLUSTERED (permission_key)
    );
END;

-- =============================================================================
-- 3. dbo.role_permissions (67 default mappings: 25 + 21 + 12 + 9)
--    UQ_role_permissions_pair (role_id, permission_key) covers all role_id
--    lookups, so no separate redundant role_id index is created.
-- =============================================================================
IF OBJECT_ID(N'dbo.role_permissions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.role_permissions (
        role_permission_id INT IDENTITY(1,1) NOT NULL,
        role_id            INT               NOT NULL,
        permission_key     NVARCHAR(80)      NOT NULL,
        created_at         DATETIME2(0)      NOT NULL CONSTRAINT DF_role_permissions_created_at DEFAULT (SYSDATETIME()),

        CONSTRAINT PK_role_permissions      PRIMARY KEY CLUSTERED (role_permission_id),
        CONSTRAINT UQ_role_permissions_pair UNIQUE NONCLUSTERED (role_id, permission_key),
        CONSTRAINT FK_role_permissions_role FOREIGN KEY (role_id)
            REFERENCES dbo.roles (role_id) ON DELETE CASCADE,
        CONSTRAINT FK_role_permissions_perm FOREIGN KEY (permission_key)
            REFERENCES dbo.permissions (permission_key) ON UPDATE CASCADE ON DELETE CASCADE
    );
END;

-- =============================================================================
-- 4. dbo.users
-- =============================================================================
IF OBJECT_ID(N'dbo.users', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.users (
        user_id       INT IDENTITY(1,1) NOT NULL,
        employee_code NVARCHAR(30)      NOT NULL,
        full_name     NVARCHAR(100)     NOT NULL,
        email         NVARCHAR(120)     NULL,
        phone_number  NVARCHAR(25)      NULL,
        password_hash NVARCHAR(255)     NOT NULL,
        department    NVARCHAR(80)      NULL,
        plant         NVARCHAR(80)      NULL,
        role_id       INT               NOT NULL,
        status        NVARCHAR(20)      NOT NULL CONSTRAINT DF_users_status        DEFAULT (N'Active'),
        token_version INT               NOT NULL CONSTRAINT DF_users_token_version DEFAULT (0),
        last_login_at DATETIME2(0)      NULL,
        created_at    DATETIME2(0)      NOT NULL CONSTRAINT DF_users_created_at    DEFAULT (SYSDATETIME()),
        updated_at    DATETIME2(0)      NOT NULL CONSTRAINT DF_users_updated_at    DEFAULT (SYSDATETIME()),

        CONSTRAINT PK_users               PRIMARY KEY CLUSTERED (user_id),
        CONSTRAINT UQ_users_employee_code UNIQUE NONCLUSTERED (employee_code),
        CONSTRAINT FK_users_role          FOREIGN KEY (role_id)
            REFERENCES dbo.roles (role_id) ON DELETE NO ACTION,
        CONSTRAINT CHK_users_status       CHECK (status IN (N'Active', N'Inactive'))
    );
END;

-- Filtered unique index: allows multiple NULL emails while keeping non-null emails unique
IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'UX_users_email_notnull'
      AND object_id = OBJECT_ID(N'dbo.users')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX UX_users_email_notnull
        ON dbo.users (email)
        WHERE email IS NOT NULL;
END;

-- Non-clustered index for role assignment counts and active user queries
IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_users_role_status'
      AND object_id = OBJECT_ID(N'dbo.users')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_users_role_status
        ON dbo.users (role_id, status);
END;
