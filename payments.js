import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import rateLimit from "express-rate-limit";
const router = Router();
router.use(requireAuth);
const plans = { student_term: { amount: 200, role: "student" }, teacher_term: { amount: 500, role: "teacher" } };
const paymentRequestLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false, message: { error: "وصلت للحد المسموح من طلبات الدفع. حاول مرة أخرى بعد ساعة." } });
router.get("/details", async (_req,res,next)=>{try{
 const r=await pool.query("SELECT setting_value FROM platform_settings WHERE setting_key='vodafone_cash_number'");
 const n=r.rows[0]?.setting_value; res.json({provider:"Vodafone Cash",phone:typeof n==='string'?n:"",plans:{student_term:200,teacher_term:500},currency:"EGP",note:"حوّل المبلغ ثم أرسل رقم العملية. لن يتفعل الاشتراك إلا بعد مراجعة المالك."});
 }catch(e){next(e)}});
router.post("/requests", paymentRequestLimit, async(req,res,next)=>{
 const {planType,senderPhone,transactionReference}=req.body||{}; const plan=plans[planType];
 if(!plan)return res.status(400).json({error:"نوع الاشتراك غير صالح."});
 if(!/^[0-9+\s()-]{8,24}$/.test(String(senderPhone||"")))return res.status(400).json({error:"رقم المحوّل غير صالح."});
 if(typeof transactionReference!=="string"||transactionReference.trim().length<5||transactionReference.trim().length>120)return res.status(400).json({error:"أدخل رقم العملية بشكل صحيح."});
 try{
  const role=await pool.query("SELECT 1 FROM user_roles WHERE user_id=$1 AND role=$2",[req.auth.sub,plan.role]);
  if(!role.rowCount)return res.status(403).json({error:"نوع الحساب لا يطابق هذا الاشتراك."});
  const setting=await pool.query("SELECT setting_value FROM platform_settings WHERE setting_key='vodafone_cash_number'");
  if(!setting.rows[0]||!setting.rows[0].setting_value||setting.rows[0].setting_value==='')return res.status(503).json({error:"رقم فودافون كاش لم يضبطه مالك المنصة بعد."});
  const r=await pool.query(`INSERT INTO payment_requests(user_id,plan_type,amount_egp,sender_phone,transaction_reference)
   VALUES($1,$2,$3,$4,$5) RETURNING id,plan_type,amount_egp,status,created_at`,[req.auth.sub,planType,plan.amount,String(senderPhone).trim(),transactionReference.trim()]);
  res.status(201).json({request:r.rows[0],message:"تم تسجيل طلب الدفع. انتظر مراجعة الإدارة؛ لا ترسل بيانات حساسة."});
 }catch(e){if(e.code==='23505')return res.status(409).json({error:"رقم العملية مسجل من قبل."});next(e)}
});
router.get("/my-requests",async(req,res,next)=>{try{const r=await pool.query("SELECT id,plan_type,amount_egp,status,owner_note,created_at,reviewed_at FROM payment_requests WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",[req.auth.sub]);res.json({requests:r.rows})}catch(e){next(e)}});
router.get("/owner/requests",requireRole("owner"),async(req,res,next)=>{try{const r=await pool.query(`SELECT p.id,p.plan_type,p.amount_egp,p.sender_phone,p.transaction_reference,p.status,p.created_at,p.owner_note,u.full_name,u.phone user_phone
 FROM payment_requests p JOIN users u ON u.id=p.user_id ORDER BY CASE p.status WHEN 'pending' THEN 0 ELSE 1 END,p.created_at DESC LIMIT 300`);res.json({requests:r.rows})}catch(e){next(e)}});
router.patch("/owner/requests/:id/review",requireRole("owner"),async(req,res,next)=>{
 const {decision,note=""}=req.body||{};if(!['approved','rejected'].includes(decision))return res.status(400).json({error:"قرار المراجعة غير صالح."});if(typeof note!=="string"||note.length>1000)return res.status(400).json({error:"ملاحظة المراجعة غير صالحة."});if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id))return res.status(400).json({error:"رقم طلب الدفع غير صالح."});
 const c=await pool.connect();try{await c.query('BEGIN');
 const p=await c.query("SELECT * FROM payment_requests WHERE id=$1 FOR UPDATE",[req.params.id]);if(!p.rowCount){await c.query('ROLLBACK');return res.status(404).json({error:"طلب الدفع غير موجود."})}
 const item=p.rows[0];if(item.status!=='pending'){await c.query('ROLLBACK');return res.status(409).json({error:"تمت مراجعة الطلب بالفعل."})}
 await c.query("UPDATE payment_requests SET status=$2,owner_note=$3,reviewed_by=$4,reviewed_at=now() WHERE id=$1",[item.id,decision,note.trim(),req.auth.sub]);
 if(decision==='approved'){
  const expected=plans[item.plan_type];
  const roleCheck=expected?await c.query("SELECT 1 FROM user_roles WHERE user_id=$1 AND role=$2",[item.user_id,expected.role]):{rowCount:0};
  if(!expected||!roleCheck.rowCount||Number(item.amount_egp)!==expected.amount){await c.query("ROLLBACK");return res.status(409).json({error:"تعذر اعتماد الطلب بسبب عدم تطابق نوع الحساب أو قيمة الاشتراك."});}
  const sub=await c.query(`INSERT INTO subscriptions(user_id,subscription_type,amount_egp,starts_at,status) VALUES($1,$2,$3,now(),'active') RETURNING id`,[item.user_id,item.plan_type,item.amount_egp]);
  await c.query("INSERT INTO payments(user_id,subscription_id,provider,provider_reference,amount_egp,status,paid_at) VALUES($1,$2,'vodafone_cash',$3,$4,'succeeded',now())",[item.user_id,sub.rows[0].id,item.transaction_reference,item.amount_egp]);
  if(item.plan_type==='teacher_term')await c.query("UPDATE teacher_profiles SET subscription_status='active' WHERE user_id=$1",[item.user_id]);
 }
 await c.query("INSERT INTO audit_logs(actor_user_id,action,target_type,target_id,details) VALUES($1,$2,'payment_request',$3,$4::jsonb)",[req.auth.sub,'payment_request.'+decision,item.id,JSON.stringify({amount_egp:item.amount_egp,plan_type:item.plan_type})]);
 await c.query('COMMIT');res.json({message:decision==='approved'?'تم اعتماد الدفع وتفعيل الاشتراك.':'تم رفض طلب الدفع.',status:decision});
 }catch(e){await c.query('ROLLBACK');if(e.code==='23505')return res.status(409).json({error:"رقم العملية سبق تسجيله كدفعة ناجحة."});next(e)}finally{c.release()}
});
router.patch("/owner/settings/vodafone-number",requireRole("owner"),async(req,res,next)=>{const phone=String(req.body?.phone||'').trim();if(phone&&!/^[0-9+\s()-]{8,24}$/.test(phone))return res.status(400).json({error:"رقم فودافون كاش غير صالح."});try{await pool.query(`INSERT INTO platform_settings(setting_key,setting_value,description,updated_at) VALUES('vodafone_cash_number',$1::jsonb,'رقم فودافون كاش المستلم',now()) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=now()`,[JSON.stringify(phone)]);res.json({phone,message:"تم تحديث رقم استقبال فودافون كاش."})}catch(e){next(e)}});
export default router;
