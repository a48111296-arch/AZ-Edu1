import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth, requireRole("owner"));


router.patch("/teachers/content/:id/review", async (req, res, next) => {
  const { decision } = req.body || {};
  if (!["published", "rejected"].includes(decision)) {
    return res.status(400).json({ error: "قرار المراجعة يجب أن يكون published أو rejected." });
  }
  let contentId;
  try { contentId = String(req.params.id); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(contentId)) throw new Error("invalid"); }
  catch { return res.status(400).json({ error: "معرّف المحتوى غير صالح." }); }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const updated = await client.query(
      `UPDATE learning_content SET publication_status = $1
       WHERE id = $2 AND publication_status IN ('draft','scheduled')
       RETURNING id, title, publication_status, teacher_user_id`,
      [decision, contentId]
    );
    if (!updated.rowCount) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "المحتوى غير موجود أو تمت مراجعته بالفعل." });
    }
    await client.query(
      `INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, details)
       VALUES ($1,$2,'learning_content',$3,$4::jsonb)`,
      [req.auth.sub, decision === "published" ? "content.approved" : "content.rejected", contentId, JSON.stringify({ publication_status: decision })]
    );
    await client.query("COMMIT");
    res.json({ content: updated.rows[0], message: decision === "published" ? "تم اعتماد المحتوى." : "تم رفض المحتوى." });
  } catch (err) {
    await client.query("ROLLBACK");
    next(err);
  } finally { client.release(); }
});

router.get("/overview", async (_req, res, next) => {
  try {
    const [users, roles, content, subs, payments] = await Promise.all([
      pool.query("SELECT COUNT(*)::int AS total FROM users WHERE status <> 'deleted'"),
      pool.query("SELECT role, COUNT(*)::int AS total FROM user_roles GROUP BY role ORDER BY role"),
      pool.query("SELECT publication_status, COUNT(*)::int AS total FROM learning_content GROUP BY publication_status"),
      pool.query("SELECT status, COUNT(*)::int AS total FROM subscriptions GROUP BY status"),
      pool.query("SELECT status, COUNT(*)::int AS total, COALESCE(SUM(amount_egp),0)::numeric(12,2) AS amount_egp FROM payments GROUP BY status")
    ]);
    res.json({
      users: users.rows[0].total,
      accountsByRole: roles.rows,
      contentByStatus: content.rows,
      subscriptionsByStatus: subs.rows,
      paymentsByStatus: payments.rows
    });
  } catch (err) { next(err); }
});

router.get("/users", async (req, res, next) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  try {
    const result = await pool.query(
      `SELECT u.id, u.full_name, u.phone, u.email, u.status, u.created_at,
              COALESCE(array_agg(r.role) FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
       FROM users u LEFT JOIN user_roles r ON r.user_id = u.id
       WHERE u.status <> 'deleted'
       GROUP BY u.id ORDER BY u.created_at DESC LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    res.json({ users: result.rows, limit, offset });
  } catch (err) { next(err); }
});

router.get("/teachers/content", async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT c.id, c.title, c.content_type, c.publication_status, c.created_at,
              u.id AS teacher_id, u.full_name AS teacher_name, s.name AS subject_name
       FROM learning_content c
       JOIN users u ON u.id = c.teacher_user_id
       LEFT JOIN subjects s ON s.id = c.subject_id
       ORDER BY c.created_at DESC LIMIT 200`
    );
    res.json({ content: result.rows });
  } catch (err) { next(err); }
});

export default router;

