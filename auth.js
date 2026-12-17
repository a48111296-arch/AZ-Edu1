import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import rateLimit from "express-rate-limit";

const router = Router();
const allowedPublicRoles = new Set(["student", "teacher", "parent"]);
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: "draft-7", legacyHeaders: false, skipSuccessfulRequests: true, message: { error: "محاولات دخول كثيرة. انتظر 15 دقيقة ثم حاول مرة أخرى." } });
const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: "draft-7", legacyHeaders: false, message: { error: "تم تجاوز عدد محاولات التسجيل. حاول لاحقاً." } });

function issueToken(user, roles) {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must contain at least 32 characters.");
  }
  return jwt.sign(
    { sub: user.id, roles, phone: user.phone },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "2h", issuer: "az-edu-api", audience: "az-edu-app" }
  );
}

router.post("/register", registerLimiter, async (req, res, next) => {
  const { fullName, phone, email = null, password, role, educationTrack = null, grade = null, subject = null } = req.body || {};
  if (!fullName || !phone || !password || !role) {
    return res.status(400).json({ error: "الاسم ورقم الهاتف وكلمة المرور ونوع الحساب حقول مطلوبة." });
  }
  if (!allowedPublicRoles.has(role)) {
    return res.status(400).json({ error: "نوع الحساب غير مسموح بالتسجيل العام." });
  }
  if (String(password).length < 10) {
    return res.status(400).json({ error: "كلمة المرور يجب ألا تقل عن 10 أحرف." });
  }
  if (!/^[0-9+\-\s()]{8,32}$/.test(String(phone))) {
    return res.status(400).json({ error: "رقم الهاتف غير صالح." });
  }
  if (role === "student" && educationTrack && !["general", "azhar"].includes(educationTrack)) {
    return res.status(400).json({ error: "نوع التعليم غير صالح." });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const userResult = await client.query(
      `INSERT INTO users(full_name, phone, email) VALUES ($1,$2,$3) RETURNING id, full_name, phone, email, status`,
      [String(fullName).trim(), String(phone).trim(), email ? String(email).trim() : null]
    );
    const user = userResult.rows[0];
    const passwordHash = await bcrypt.hash(String(password), 12);
    await client.query(
      "INSERT INTO user_credentials(user_id, password_hash) VALUES ($1,$2)",
      [user.id, passwordHash]
    );
    await client.query("INSERT INTO user_roles(user_id, role) VALUES ($1,$2)", [user.id, role]);
    await client.query("INSERT INTO wallets(user_id,balance_coins) VALUES ($1,0) ON CONFLICT(user_id) DO NOTHING", [user.id]);

    if (role === "student") {
      await client.query(
        "INSERT INTO student_profiles(user_id, education_track, grade) VALUES ($1,$2,$3)",
        [user.id, educationTrack, grade]
      );
    } else if (role === "teacher") {
      await client.query(
        "INSERT INTO teacher_profiles(user_id, subject) VALUES ($1,$2)",
        [user.id, subject]
      );
    }
    await client.query("COMMIT");
    const token = issueToken(user, [role]);
    return res.status(201).json({
      message: "تم إنشاء الحساب.",
      token,
      user: { id: user.id, fullName: user.full_name, phone: user.phone, email: user.email, roles: [role] }
    });
  } catch (err) {
    await client.query("ROLLBACK");
    if (err.code === "23505") return res.status(409).json({ error: "رقم الهاتف أو البريد الإلكتروني مسجل بالفعل." });
    next(err);
  } finally {
    client.release();
  }
});

router.post("/login", loginLimiter, async (req, res, next) => {
  const { phone, password } = req.body || {};
  if (!phone || !password) return res.status(400).json({ error: "أدخل رقم الهاتف وكلمة المرور." });
  try {
    const result = await pool.query(
      `SELECT u.id, u.full_name, u.phone, u.email, u.status, c.password_hash,
              COALESCE(array_agg(r.role) FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
       FROM users u
       JOIN user_credentials c ON c.user_id = u.id
       LEFT JOIN user_roles r ON r.user_id = u.id
       WHERE u.phone = $1
       GROUP BY u.id, c.password_hash`,
      [String(phone).trim()]
    );
    const user = result.rows[0];
    if (!user || user.status !== "active" || !(await bcrypt.compare(String(password), user.password_hash))) {
      return res.status(401).json({ error: "رقم الهاتف أو كلمة المرور غير صحيحة." });
    }
    const token = issueToken(user, user.roles);
    return res.json({
      token,
      user: { id: user.id, fullName: user.full_name, phone: user.phone, email: user.email, roles: user.roles }
    });
  } catch (err) { next(err); }
});

router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.full_name, u.phone, u.email, u.status,
              COALESCE(array_agg(r.role) FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
       FROM users u LEFT JOIN user_roles r ON r.user_id = u.id
       WHERE u.id = $1 GROUP BY u.id`,
      [req.auth.sub]
    );
    if (!result.rows[0]) return res.status(404).json({ error: "الحساب غير موجود." });
    const u = result.rows[0];
    res.json({ user: { id: u.id, fullName: u.full_name, phone: u.phone, email: u.email, status: u.status, roles: u.roles } });
  } catch (err) { next(err); }
});

export default router;
