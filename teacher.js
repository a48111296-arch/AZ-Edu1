import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth, requireRole("teacher"));
const allowedTypes = new Set(["video", "summary", "booklet", "worksheet", "exam", "solution", "live_class"]);
const allowedTracks = new Set(["general", "azhar"]);
const allowedAccess = new Set(["subscribers", "free", "purchased"]);
const validDate = (v) => v == null || v === "" || (typeof v === "string" && Number.isFinite(Date.parse(v)));
const validText = (v, max) => v == null || (typeof v === "string" && v.length <= max);
const validUuid = (v) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);

router.get("/content", async (req, res, next) => {
  try {
    const r = await pool.query(`SELECT id,title,content_type,description,price_coins,publication_status,created_at FROM learning_content WHERE teacher_user_id=$1 ORDER BY created_at DESC LIMIT 200`, [req.auth.sub]);
    res.json({ content: r.rows });
  } catch (e) { next(e); }
});

router.post("/content", async (req, res, next) => {
  const { title, contentType, description = null, priceCoins = null } = req.body || {};
  if (typeof title !== "string" || !title.trim() || title.trim().length > 240) return res.status(400).json({ error: "عنوان المحتوى مطلوب وبحد أقصى 240 حرفاً." });
  if (!allowedTypes.has(contentType)) return res.status(400).json({ error: "نوع المحتوى غير صالح." });
  if (priceCoins !== null && (!Number.isInteger(priceCoins) || priceCoins < 0 || priceCoins > 1000000)) return res.status(400).json({ error: "سعر العملات غير صالح." });
  if (!validText(description, 5000)) return res.status(400).json({ error: "وصف المحتوى طويل أو غير صالح." });
  try {
    const r = await pool.query(`INSERT INTO learning_content(teacher_user_id,title,content_type,description,price_coins,publication_status) VALUES($1,$2,$3,$4,$5,'draft') RETURNING id,title,content_type,description,price_coins,publication_status,created_at`, [req.auth.sub,title.trim(),contentType,description,priceCoins]);
    res.status(201).json({ content: r.rows[0], message: "تم حفظ المحتوى كمسودة تنتظر مراجعة الإدارة." });
  } catch (e) { next(e); }
});

router.get("/lessons", async (req, res, next) => {
  try {
    const r = await pool.query(`SELECT id,title,description,subject_id,education_track,grade,starts_at,duration_minutes,access_type,status,created_at FROM lessons WHERE teacher_user_id=$1 ORDER BY created_at DESC LIMIT 200`, [req.auth.sub]);
    res.json({ lessons: r.rows });
  } catch (e) { next(e); }
});

router.post("/lessons", async (req, res, next) => {
  const { title, description = null, subjectId = null, educationTrack = null, grade = null, startsAt = null, durationMinutes = null, accessType = "subscribers" } = req.body || {};
  if (typeof title !== "string" || !title.trim() || title.trim().length > 240 || !allowedAccess.has(accessType)) return res.status(400).json({ error: "عنوان الدرس أو طريقة إتاحته غير صالحة." });
  if (!validText(description, 5000) || !validText(grade, 80) || (educationTrack !== null && !allowedTracks.has(educationTrack))) return res.status(400).json({ error: "وصف الدرس أو الصف أو المسار التعليمي غير صالح." });
  if (subjectId !== null && !validUuid(subjectId)) return res.status(400).json({ error: "المادة المختارة غير صالحة." });
  if (!validDate(startsAt) || (durationMinutes !== null && (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 600))) return res.status(400).json({ error: "موعد الدرس أو مدته غير صالحة." });
  try {
    if (subjectId) {
      const s = await pool.query("SELECT education_track,grade,is_active FROM subjects WHERE id=$1", [subjectId]);
      if (!s.rowCount || !s.rows[0].is_active) return res.status(400).json({ error: "المادة غير موجودة أو غير مفعلة." });
      if ((educationTrack && educationTrack !== s.rows[0].education_track) || (grade && grade !== s.rows[0].grade)) return res.status(400).json({ error: "الصف أو المسار لا يطابق المادة المختارة." });
    }
    const r = await pool.query(`INSERT INTO lessons(teacher_user_id,title,description,subject_id,education_track,grade,starts_at,duration_minutes,access_type,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'draft') RETURNING id,title,description,subject_id,education_track,grade,starts_at,duration_minutes,access_type,status,created_at`, [req.auth.sub,title.trim(),description,subjectId,educationTrack,grade,startsAt || null,durationMinutes,accessType]);
    res.status(201).json({ lesson: r.rows[0], message: "تم حفظ الدرس كمسودة." });
  } catch (e) { next(e); }
});

router.get("/exams", async (req, res, next) => {
  try {
    const r = await pool.query(`SELECT e.id,e.title,e.lesson_id,e.duration_minutes,e.max_attempts,e.starts_at,e.ends_at,e.status,e.created_at,COUNT(q.id)::int AS questions_count FROM exams e LEFT JOIN exam_questions q ON q.exam_id=e.id WHERE e.teacher_user_id=$1 GROUP BY e.id ORDER BY e.created_at DESC LIMIT 200`, [req.auth.sub]);
    res.json({ exams: r.rows });
  } catch (e) { next(e); }
});

router.post("/exams", async (req, res, next) => {
  const { title, lessonId = null, durationMinutes, maxAttempts = 1, startsAt = null, endsAt = null, questions = [] } = req.body || {};
  if (typeof title !== "string" || !title.trim() || title.trim().length > 240 || !Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 600 || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20 || !Array.isArray(questions) || questions.length < 1 || questions.length > 200) return res.status(400).json({ error: "بيانات الامتحان غير صالحة." });
  if (!validDate(startsAt) || !validDate(endsAt) || (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt))) return res.status(400).json({ error: "موعد بداية الامتحان ونهايته غير صالح." });
  if (lessonId !== null && !validUuid(lessonId)) return res.status(400).json({ error: "الدرس المرتبط بالامتحان غير صالح." });
  for (const q of questions) {
    if (!q || typeof q.questionText !== "string" || !q.questionText.trim() || q.questionText.trim().length > 5000 || !Array.isArray(q.options) || q.options.length < 2 || q.options.length > 8 || q.options.some(v => typeof v !== "string" || !v.trim() || v.length > 1000) || !Number.isInteger(q.correctOptionIndex) || q.correctOptionIndex < 0 || q.correctOptionIndex >= q.options.length || !Number.isFinite(q.points ?? 1) || (q.points ?? 1) <= 0 || (q.points ?? 1) > 1000) return res.status(400).json({ error: "يوجد سؤال أو اختيار أو درجة غير صالحة." });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (lessonId) {
      const l = await client.query("SELECT id FROM lessons WHERE id=$1 AND teacher_user_id=$2 FOR SHARE", [lessonId,req.auth.sub]);
      if (!l.rowCount) { await client.query("ROLLBACK"); return res.status(403).json({ error: "لا يمكن ربط الامتحان بدرس لا تملكه." }); }
    }
    const e = await client.query(`INSERT INTO exams(teacher_user_id,lesson_id,title,duration_minutes,max_attempts,starts_at,ends_at,status) VALUES($1,$2,$3,$4,$5,$6,$7,'draft') RETURNING id`, [req.auth.sub,lessonId,title.trim(),durationMinutes,maxAttempts,startsAt || null,endsAt || null]);
    for (const q of questions) await client.query("INSERT INTO exam_questions(exam_id,question_text,options,correct_option_index,points) VALUES($1,$2,$3::jsonb,$4,$5)", [e.rows[0].id,q.questionText.trim(),JSON.stringify(q.options.map(v => v.trim())),q.correctOptionIndex,q.points ?? 1]);
    await client.query("COMMIT");
    res.status(201).json({ examId: e.rows[0].id, message: "تم حفظ الامتحان كمسودة." });
  } catch (e) { await client.query("ROLLBACK"); next(e); }
  finally { client.release(); }
});

export default router;
