// Reusable permission-checking middleware (requires authenticateToken to run first)

export const requirePermission = (requiredPermission) => (req, res, next) => {
  if (!req.user || !Array.isArray(req.permissions)) {
    return res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
  }

  if (!req.permissions.includes(requiredPermission)) {
    return res.status(403).json({
      success: false,
      message: "Access denied. Insufficient permissions.",
    });
  }

  return next();
};

export default requirePermission;
