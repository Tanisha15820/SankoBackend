
import "dotenv/config";
import bcrypt from "bcryptjs";
import { connectDB, sql } from "../config/db.js";

const bootstrapAdmin = async () => {
    let pool;

    try {
        const employeeCode = process.env.INITIAL_ADMIN_EMPLOYEE_CODE?.trim();
        const fullName = process.env.INITIAL_ADMIN_FULL_NAME?.trim();
        const password = process.env.INITIAL_ADMIN_PASSWORD;

        const email = process.env.INITIAL_ADMIN_EMAIL?.trim() || null;
        const phone = process.env.INITIAL_ADMIN_PHONE?.trim() || null;
        const department = process.env.INITIAL_ADMIN_DEPARTMENT?.trim() || null;
        const plant = process.env.INITIAL_ADMIN_PLANT?.trim() || null;

        if (!employeeCode || !fullName || !password) {
            throw new Error("Admin employee code, name and password are required in .env");
        }

        if (password.length < 8) {
            throw new Error("Admin password must be at least 8 characters.");
        }

        pool = await connectDB();

        const roleResult = await pool.request().query(`
      SELECT role_id
      FROM dbo.roles
      WHERE role_name = N'Admin'
    `);

        if (roleResult.recordset.length === 0) {
            throw new Error("Admin role not found. Please seed roles first.");
        }

        const roleId = roleResult.recordset[0].role_id;

        const existingUser = await pool.request()
            .input("employeeCode", sql.NVarChar(30), employeeCode)
            .query(`
        SELECT user_id
        FROM dbo.users
        WHERE employee_code = @employeeCode
      `);

        if (existingUser.recordset.length > 0) {
            throw new Error("This employee code already exists.");
        }

        if (email) {
            const existingEmail = await pool.request()
                .input("email", sql.NVarChar(120), email)
                .query(`
          SELECT user_id
          FROM dbo.users
          WHERE email = @email
        `);

            if (existingEmail.recordset.length > 0) {
                throw new Error("This email is already registered.");
            }
        }

        const passwordHash = await bcrypt.hash(password, 10);

        await pool.request()
            .input("employeeCode", sql.NVarChar(30), employeeCode)
            .input("fullName", sql.NVarChar(100), fullName)
            .input("email", sql.NVarChar(120), email)
            .input("phone", sql.NVarChar(25), phone)
            .input("passwordHash", sql.NVarChar(255), passwordHash)
            .input("department", sql.NVarChar(80), department)
            .input("plant", sql.NVarChar(80), plant)
            .input("roleId", sql.Int, roleId)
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
        VALUES (
          @employeeCode,
          @fullName,
          @email,
          @phone,
          @passwordHash,
          @department,
          @plant,
          @roleId,
          N'Active'
        )
      `);

        console.log("Initial Admin account created successfully.");

    } catch (error) {
        console.error("Admin bootstrap failed:", error.message);
        process.exitCode = 1;
    } finally {
        if (pool) {
            await pool.close();
        }
    }
};

bootstrapAdmin();
