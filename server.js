import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import { connectDB } from "./config/db.js";
import authRoutes from "./routes/authRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import roleRoutes from "./routes/roleRoutes.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "SankoBackend server is running",
  });
});

app.get("/api/db-test", async (req, res) => {
  try {
    const pool = await connectDB();
    const result = await pool
      .request()
      .query("SELECT DB_NAME() AS databaseName, @@SERVERNAME AS serverName");

    res.status(200).json({
      success: true,
      message: "Connected to SQL Server successfully",
      data: result.recordset[0],
    });
  } catch (error) {
    console.error("Database connection error:", error.message);
    res.status(500).json({
      success: false,
      message: "Failed to connect to SQL Server",
      error: error.message,
    });
  }
});

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/roles", roleRoutes);

app.listen(PORT, (err) => {
  if (err) {
    console.error("Error starting server:", err.message);
    return;
  }
  console.log(`Server is running on http://localhost:${PORT}`);
});
