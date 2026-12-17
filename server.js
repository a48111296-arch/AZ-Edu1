import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import authRoutes from "./routes/auth.js";
import ownerRoutes from "./routes/owner.js";
import teacherRoutes from "./routes/teacher.js";
import platformRoutes from "./routes/platform.js";
import paymentRoutes from "./routes/payments.js";
import { pool } from "./db.js";

const app = express();
app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
  origin: (process.env.CORS_ORIGIN || "http://localhost:5500").split(",").map(s => s.trim()),
  methods: ["GET", "POST", "PATCH", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));
app.use(express.json({ limit: "1mb" }));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: "draft-7", legacyHeaders: false }));

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", service: "AZ Edu API", database: "connected" });
  } catch {
    res.status(503).json({ status: "unavailable", service: "AZ Edu API", database: "disconnected" });
  }
});
app.use("/api/auth", authRoutes);
app.use("/api/owner", ownerRoutes);
app.use("/api/teacher", teacherRoutes);
app.use("/api/platform", platformRoutes);
app.use("/api/payments", paymentRoutes);
app.use((_req, res) => res.status(404).json({ error: "المسار غير موجود." }));
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "حدث خطأ داخلي. راجع سجلات الخادم." });
});

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => console.log(`AZ Edu API listening on port ${port}`));
