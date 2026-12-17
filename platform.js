import { Router } from "express";
import crypto from "node:crypto";
import rateLimit from "express-rate-limit";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
const router = Router(); router.use(requireAuth);
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
const parentCodeCreateLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 3, standardHeaders: "draft-7", legacyHeaders: false, message: { error: "طلبت رموز ربط كثيرة. حاول بعد ساعة." } });
const parentCodeVerifyLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: "draft-7", legacyHeaders: false, message: { error: "محاولات ربط كثيرة. انتظر 15 دقيقة." } });

router.get("/content", requireRole("student"), async (req,res,next)=>{ try {
 const profile=await pool.query("SELECT education_track,grade FROM student_profiles WHERE user_id=$1",[req.auth.sub]);
 if(!profile.rowCount) return res.status(403).json({error:"ملف الطالب غير مكتمل."});
 const {education_track,grade}=profile.rows[0];
 const r=await pool.query(`SELECT c.id,c.title,c.content_type,c.description,c.price_coins,c.created_at,s.name subject_name,
 EXISTS(SELECT 1 FROM content_purchases p WHERE p.content_id=c.id AND p.buyer_user_id=$1) purchased
 FROM learning_content c LEFT JOIN subjects s ON s.id=c.subject_id
 WHERE c.publication_status='published' AND (s.id IS NULL OR (s.education_track=$2 AND s.grade=$3))
 ORDER BY c.created_at DESC LIMIT 200`,[req.auth.sub,education_track,grade]); res.json({content:r.rows});
 }catch(e){next(e)} });

router.get("/wallet", async(req,res,next)=>{try{const r=await pool.query(`SELECT COALESCE(w.balance_coins,0)::bigint balance_coins,
 COALESCE((SELECT json_agg(x) FROM (SELECT entry_type,amount_coins,description,created_at FROM coin_ledger WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50)x),'[]'::json) ledger
 FROM users u LEFT JOIN wallets w ON w.user_id=u.id WHERE u.id=$1`,[req.auth.sub]);res.json(r.rows[0]||{balance_coins:0,ledger:[]})}catch(e){next(e)}});

router.post("/content/:id/purchase",requireRole("student"),async(req,res,next)=>{const c=await pool.connect();try{await c.query("BEGIN");
 const item=await c.query("SELECT id,price_coins,teacher_user_id FROM learning_content WHERE id=$1 AND publication_status='published' FOR UPDATE",[req.params.id]);
 if(!item.rowCount){await c.query("ROLLBACK");return res.status(404).json({error:"المحتوى غير متاح."})}
 const v=item.rows[0];if(v.price_coins===null){await c.query("ROLLBACK");return res.status(400).json({error:"هذا المحتوى لا يدعم الشراء بالعملات."})}
 const prior=await c.query("SELECT id FROM content_purchases WHERE buyer_user_id=$1 AND content_id=$2",[req.auth.sub,v.id]);if(prior.rowCount){await c.query("ROLLBACK");return res.json({message:"المحتوى موجود بالفعل في مشترياتك."})}
 const w=await c.query("SELECT balance_coins FROM wallets WHERE user_id=$1 FOR UPDATE",[req.auth.sub]);const bal=Number(w.rows[0]?.balance_coins||0);
 if(bal<v.price_coins){await c.query("ROLLBACK");return res.status(402).json({error:"رصيد العملات غير كافٍ. شحن المحفظة يحتاج بوابة دفع مفعّلة."})}
 await c.query("UPDATE wallets SET balance_coins=balance_coins-$2,updated_at=now() WHERE user_id=$1",[req.auth.sub,v.price_coins]);
 await c.query("INSERT INTO content_purchases(buyer_user_id,content_id,price_coins) VALUES($1,$2,$3)",[req.auth.sub,v.id,v.price_coins]);
 const teacher=await c.query("SELECT subscription_status FROM teacher_profiles WHERE user_id=$1",[v.teacher_user_id]);const subscribed=teacher.rows[0]?.subscription_status==='active';const teacherShare=subscribed?Math.floor(v.price_coins*.4):Math.floor(v.price_coins*.5);const platformShare=v.price_coins-teacherShare;
 await c.query("INSERT INTO wallets(user_id,balance_coins) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET balance_coins=wallets.balance_coins+EXCLUDED.balance_coins,updated_at=now()",[v.teacher_user_id,teacherShare]);
 await c.query("INSERT INTO coin_ledger(user_id,related_content_id,entry_type,amount_coins,description) VALUES($1,$2,'purchase',$3,'شراء محتوى')",[req.auth.sub,v.id,-v.price_coins]);
 await c.query("INSERT INTO coin_ledger(user_id,related_content_id,entry_type,amount_coins,description) VALUES($1,$2,'teacher_earning',$3,'حصة المدرس من بيع المحتوى')",[v.teacher_user_id,v.id,teacherShare]);
 await c.query("INSERT INTO audit_logs(actor_user_id,action,target_type,target_id,details) VALUES($1,'commerce.content_sale','learning_content',$2,$3::jsonb)",[req.auth.sub,v.id,JSON.stringify({gross_coins:v.price_coins,teacher_share_coins:teacherShare,platform_share_coins:platformShare,buyer_user_id:req.auth.sub})]);
 await c.query("COMMIT");res.status(201).json({message:"تم شراء المحتوى.",teacher_share_coins:teacherShare,platform_share_coins:platformShare});
 }catch(e){await c.query("ROLLBACK");next(e)}finally{c.release()}});

router.get("/lessons",requireRole("student"),async(req,res,next)=>{try{const p=await pool.query("SELECT education_track,grade FROM student_profiles WHERE user_id=$1",[req.auth.sub]);if(!p.rowCount)return res.status(403).json({error:"ملف الطالب غير مكتمل."});const r=await pool.query(`SELECT l.id,l.title,l.description,l.starts_at,l.duration_minutes,l.access_type,u.full_name teacher_name,s.name subject_name FROM lessons l JOIN users u ON u.id=l.teacher_user_id LEFT JOIN subjects s ON s.id=l.subject_id WHERE l.status='published' AND (l.education_track IS NULL OR l.education_track=$2) AND (l.grade IS NULL OR l.grade=$3) ORDER BY l.starts_at NULLS LAST LIMIT 200`,[req.auth.sub,p.rows[0].education_track,p.rows[0].grade]);res.json({lessons:r.rows})}catch(e){next(e)}});

router.get("/exams",requireRole("student"),async(req,res,next)=>{try{
 const r=await pool.query(`SELECT e.id,e.title,e.duration_minutes,e.max_attempts,e.starts_at,e.ends_at
 FROM exams e JOIN student_profiles sp ON sp.user_id=$1
 LEFT JOIN lessons l ON l.id=e.lesson_id
 WHERE e.status='published' AND (e.starts_at IS NULL OR e.starts_at<=now()) AND (e.ends_at IS NULL OR e.ends_at>now())
 AND (e.lesson_id IS NULL OR ((l.education_track IS NULL OR l.education_track=sp.education_track) AND (l.grade IS NULL OR l.grade=sp.grade)))
 ORDER BY e.starts_at NULLS FIRST LIMIT 100`,[req.auth.sub]);res.json({exams:r.rows})
 }catch(e){next(e)}});
router.post("/exams/:id/attempts",requireRole("student"),async(req,res,next)=>{const c=await pool.connect();try{await c.query("BEGIN");const ex=await c.query(`SELECT e.* FROM exams e JOIN student_profiles sp ON sp.user_id=$2
 LEFT JOIN lessons l ON l.id=e.lesson_id
 WHERE e.id=$1 AND e.status='published' AND (e.starts_at IS NULL OR e.starts_at<=now()) AND (e.ends_at IS NULL OR e.ends_at>now())
 AND (e.lesson_id IS NULL OR ((l.education_track IS NULL OR l.education_track=sp.education_track) AND (l.grade IS NULL OR l.grade=sp.grade))) FOR UPDATE OF e`,[req.params.id,req.auth.sub]);if(!ex.rowCount){await c.query("ROLLBACK");return res.status(404).json({error:"الامتحان غير متاح الآن."})}const n=await c.query("SELECT count(*)::int n FROM exam_attempts WHERE exam_id=$1 AND student_user_id=$2",[req.params.id,req.auth.sub]);if(n.rows[0].n>=ex.rows[0].max_attempts){await c.query("ROLLBACK");return res.status(409).json({error:"وصلت للحد الأقصى للمحاولات."})}const a=await c.query("INSERT INTO exam_attempts(exam_id,student_user_id,attempt_number) VALUES($1,$2,$3) RETURNING id,started_at",[req.params.id,req.auth.sub,n.rows[0].n+1]);const q=await c.query("SELECT id,question_text,options,points FROM exam_questions WHERE exam_id=$1 ORDER BY id",[req.params.id]);await c.query("COMMIT");res.status(201).json({attempt:a.rows[0],duration_minutes:ex.rows[0].duration_minutes,questions:q.rows})}catch(e){await c.query("ROLLBACK");next(e)}finally{c.release()}});
router.post("/exams/attempts/:attemptId/submit",requireRole("student"),async(req,res,next)=>{const answers=req.body?.answers;if(!answers||typeof answers!=="object"||Array.isArray(answers))return res.status(400).json({error:"الإجابات غير صالحة."});const c=await pool.connect();try{await c.query("BEGIN");const a=await c.query("SELECT * FROM exam_attempts WHERE id=$1 AND student_user_id=$2 FOR UPDATE",[req.params.attemptId,req.auth.sub]);if(!a.rowCount){await c.query("ROLLBACK");return res.status(404).json({error:"المحاولة غير موجودة."})}if(a.rows[0].submitted_at){await c.query("ROLLBACK");return res.status(409).json({error:"تم تسليم المحاولة بالفعل."})}const ex=await c.query("SELECT duration_minutes FROM exams WHERE id=$1",[a.rows[0].exam_id]);if(Date.now()-new Date(a.rows[0].started_at).getTime()>ex.rows[0].duration_minutes*60000+30000){await c.query("ROLLBACK");return res.status(409).json({error:"انتهى وقت الامتحان."})}const qs=await c.query("SELECT id,correct_option_index,points,options FROM exam_questions WHERE exam_id=$1",[a.rows[0].exam_id]);
 const allowedIds=new Set(qs.rows.map(q=>q.id));
 if(Object.keys(answers).some(id=>!allowedIds.has(id))){await c.query("ROLLBACK");return res.status(400).json({error:"تحتوي الإجابات على أسئلة غير تابعة لهذا الامتحان."})}
 let score=0,max=0;for(const q of qs.rows){max+=Number(q.points);if(Object.prototype.hasOwnProperty.call(answers,q.id)){const choice=answers[q.id];if(!Number.isInteger(choice)||choice<0||choice>=q.options.length){await c.query("ROLLBACK");return res.status(400).json({error:"يوجد اختيار إجابة غير صالح."})}if(choice===q.correct_option_index)score+=Number(q.points)}}
 await c.query("UPDATE exam_attempts SET answers=$2::jsonb,score=$3,max_score=$4,submitted_at=now() WHERE id=$1",[req.params.attemptId,JSON.stringify(answers),score,max]);await c.query("COMMIT");res.json({score,max_score:max,submitted:true})}catch(e){await c.query("ROLLBACK");next(e)}finally{c.release()}});

router.post("/parent/link-code",requireRole("student"),parentCodeCreateLimit,async(req,res,next)=>{try{
 const code=String(crypto.randomInt(100000,1000000));
 await pool.query("UPDATE parent_link_codes SET used_at=now() WHERE student_user_id=$1 AND used_at IS NULL",[req.auth.sub]);
 await pool.query("INSERT INTO parent_link_codes(student_user_id,code_hash,expires_at) VALUES($1,$2,now()+interval '15 minutes')",[req.auth.sub,hash(code)]);
 res.json({code,expires_in_minutes:15,message:"شارك الرمز مع ولي أمرك. لا ترسله لأي شخص آخر."})
 }catch(e){next(e)}});
router.post("/parent/link",requireRole("parent"),parentCodeVerifyLimit,async(req,res,next)=>{const code=String(req.body?.code||"");if(!/^\d{6}$/.test(code))return res.status(400).json({error:"أدخل رمز الربط المكوّن من 6 أرقام."});const c=await pool.connect();try{await c.query("BEGIN");const r=await c.query("SELECT * FROM parent_link_codes WHERE code_hash=$1 AND used_at IS NULL AND expires_at>now() FOR UPDATE",[hash(code)]);if(!r.rowCount){await c.query("ROLLBACK");return res.status(400).json({error:"الرمز غير صحيح أو منتهي."})}const sid=r.rows[0].student_user_id;await c.query("INSERT INTO parent_student_links(parent_user_id,student_user_id,verification_status,verified_at) VALUES($1,$2,'verified',now()) ON CONFLICT(parent_user_id,student_user_id) DO UPDATE SET verification_status='verified',verified_at=now()",[req.auth.sub,sid]);await c.query("UPDATE parent_link_codes SET used_at=now() WHERE id=$1",[r.rows[0].id]);await c.query("COMMIT");res.json({message:"تم ربط الحساب بموافقة الطالب."})}catch(e){await c.query("ROLLBACK");next(e)}finally{c.release()}});
router.get("/parent/children",requireRole("parent"),async(req,res,next)=>{try{const r=await pool.query(`SELECT u.id,u.full_name,sp.grade,sp.education_track FROM parent_student_links l JOIN users u ON u.id=l.student_user_id LEFT JOIN student_profiles sp ON sp.user_id=u.id WHERE l.parent_user_id=$1 AND l.verification_status='verified'`,[req.auth.sub]);res.json({children:r.rows})}catch(e){next(e)}});
router.get("/parent/children/:id/progress",requireRole("parent"),async(req,res,next)=>{try{const ok=await pool.query("SELECT 1 FROM parent_student_links WHERE parent_user_id=$1 AND student_user_id=$2 AND verification_status='verified'",[req.auth.sub,req.params.id]);if(!ok.rowCount)return res.status(403).json({error:"لا يوجد ربط موثق لهذا الطالب."});const r=await pool.query("SELECT e.title,a.score,a.max_score,a.submitted_at FROM exam_attempts a JOIN exams e ON e.id=a.exam_id WHERE a.student_user_id=$1 AND a.submitted_at IS NOT NULL ORDER BY a.submitted_at DESC LIMIT 100",[req.params.id]);res.json({results:r.rows})}catch(e){next(e)}});
export default router;
