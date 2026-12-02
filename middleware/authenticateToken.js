import jwt from "jsonwebtoken";
import { connectDB, sql } from "../config/db.js";
import { getUserProfileById } from "../services/authService.js";

// Fetch only token_version internally to validate active sessions without exposing it
const getCurrentTokenVersion = async (userId) => {
  const pool = await connectDB();

  const result = await pool
    .request()
    .input("userId", sql.Int, userId)
    .query(`
      SELECT token_version
      FROM dbo.users
      WHERE user_id = @userId
    `);

  if (result.recordset.length === 0) {
    return null;
  }

  return result.recordset[0].token_version;
};

export const authenticateToken = async (req, res, next) => {
  try {
    // 1. Read Bearer token from the Authorization header
    const authHeader = req.headers?.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication token is missing.",
      });
    }

    const token = authHeader.slice(7).trim();

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication token is missing.",
      });
    }

    // 2. Ensure JWT_SECRET is configured
    const secret = process.env.JWT_SECRET?.trim();

    if (!secret) {
      return res.status(500).json({
        success: false,
        message: "Server authentication configuration error.",
      });
    }

    // 3. Verify JWT signature and expiration
    let decoded;
    try {
      decoded = jwt.verify(token, secret);
    } catch (verifyError) {
      if (verifyError.name === "TokenExpiredError") {
        return res.status(401).json({
          success: false,
          message: "Authentication token has expired. Please log in again.",
        });
      }

      return res.status(401).json({
        success: false,
        message: "Invalid authentication token.",
      });
    }

    if (!decoded?.userId) {
      return res.status(401).json({
        success: false,
        message: "Invalid authentication token.",
      });
    }

    // 4. Fetch live user profile, role, and permissions from SankoDB
    let profile;
    try {
      profile = await getUserProfileById(decoded.userId);
    } catch (profileError) {
      // User deleted / does not exist
      if (profileError.statusCode === 404) {
        return res.status(401).json({
          success: false,
          message: "User account not found. Please log in again.",
        });
      }

      // User account is Inactive
      if (profileError.statusCode === 403) {
        return res.status(403).json({
          success: false,
          message: profileError.message,
        });
      }

      throw profileError;
    }

    // 5. Verify tokenVersion matches the database user's current token_version
    const currentTokenVersion = await getCurrentTokenVersion(decoded.userId);

    if (
      currentTokenVersion === null ||
      typeof decoded.tokenVersion !== "number" ||
      decoded.tokenVersion !== currentTokenVersion
    ) {
      return res.status(401).json({
        success: false,
        message: "Session is no longer valid. Please log in again.",
      });
    }

    // 6. Attach safe user, role, and permissions to request object
    req.user = profile.user;
    req.role = profile.role;
    req.permissions = profile.permissions;

    return next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Authentication verification failed.",
    });
  }
};

export default authenticateToken;
