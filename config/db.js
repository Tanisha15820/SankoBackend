// import dotenv from "dotenv";
// import sql from "mssql";
// import sqlWindows from "mssql/msnodesqlv8.js";

// dotenv.config();

// const authType = (process.env.DB_AUTH_TYPE || "windows").toLowerCase();

// // Build configuration from environment variables (local Windows Auth vs future hosted SQL Auth)
// const getDbConfig = () => {
//   if (authType === "windows") {
//     const driver = process.env.DB_ODBC_DRIVER || "ODBC Driver 17 for SQL Server";
//     const server = process.env.DB_SERVER || ".\\SQLEXPRESS";
//     const database = process.env.DB_DATABASE || "SankoDB";

//     return {
//       connectionString: `Driver={${driver}};Server=${server};Database=${database};Trusted_Connection=Yes;TrustServerCertificate=Yes;`,
//       pool: {
//         max: 10,
//         min: 0,
//         idleTimeoutMillis: 30000,
//       },
//     };
//   }
//   8
//   return {
//     user: process.env.DB_USER,
//     password: process.env.DB_PASSWORD,
//     server: process.env.DB_SERVER,
//     port: Number(process.env.DB_PORT) || 1433,
//     database: process.env.DB_DATABASE,
//     options: {
//       encrypt: process.env.DB_ENCRYPT === "true",
//       trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE === "true",
//     },
//     pool: {
//       max: 10,
//       min: 0,
//       idleTimeoutMillis: 30000,
//     },
//   };
// };

// let pool = null;

// export const connectDB = async () => {
//   if (pool && pool.connected) {
//     return pool;
//   }

//   const client = authType === "windows" ? sqlWindows : sql;
//   const config = getDbConfig();

//   pool = await new client.ConnectionPool(config).connect();
//   return pool;
// };

// export { sql };


import dotenv from "dotenv";
import sql from "mssql";

dotenv.config();

// Build configuration dynamically when connectDB() is called
const getDbConfig = (authType) => {
  if (authType === "windows") {
    const driver = process.env.DB_ODBC_DRIVER || "ODBC Driver 17 for SQL Server";
    const server = process.env.DB_SERVER || ".\\SQLEXPRESS";
    const database = process.env.DB_DATABASE || "SankoDB";

    return {
      connectionString: `Driver={${driver}};Server=${server};Database=${database};Trusted_Connection=Yes;TrustServerCertificate=Yes;`,
      pool: {
        max: 10,
        min: 0,
        idleTimeoutMillis: 30000,
      },
    };
  }

  return {
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    server: process.env.DB_SERVER || "localhost",
    port: Number(process.env.DB_PORT) || 1433,
    database: process.env.DB_DATABASE || "SankoDB",
    options: {
      encrypt: process.env.DB_ENCRYPT === "true",
      trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE !== "false",
    },
    pool: {
      max: 10,
      min: 0,
      idleTimeoutMillis: 30000,
    },
  };
};

let pool = null;

export const connectDB = async () => {
  if (pool && pool.connected) {
    return pool;
  }

  const authType = (process.env.DB_AUTH_TYPE || "sql").trim().toLowerCase();
  const config = getDbConfig(authType);

  if (authType === "windows") {
    const { default: sqlWindows } = await import("mssql/msnodesqlv8.js");
    pool = await new sqlWindows.ConnectionPool(config).connect();
  } else {
    pool = await new sql.ConnectionPool(config).connect();
  }

  return pool;
};

export { sql };

