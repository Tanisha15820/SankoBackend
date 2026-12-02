import jwt from "jsonwebtoken";

export const generateToken = (
  { userId, employeeCode, roleId, roleName, tokenVersion = 0 } = {},
  rememberMe = false
) => {
  const secret = process.env.JWT_SECRET?.trim();

  if (!secret) {
    throw new Error("JWT_SECRET is missing in environment variables.");
  }

  if (!userId || !employeeCode || !roleId || !roleName) {
    throw new Error(
      "Missing required user fields (userId, employeeCode, roleId, roleName) for JWT generation."
    );
  }

  // Minimal payload only — never include password, password_hash, email, or permissions
  const payload = {
    userId,
    employeeCode,
    roleId,
    roleName,
    tokenVersion,
  };

  const expiresIn = rememberMe ? "7d" : "8h";

  return jwt.sign(payload, secret, { expiresIn });
};

export default generateToken;
