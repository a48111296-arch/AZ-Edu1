-- AZ Edu PostgreSQL starter schema
-- This is a deployment blueprint; it does not create a hosted database by itself.
-- Store password hashes only in a dedicated authentication provider/service.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(180) NOT NULL,
  phone VARCHAR(32) NOT NULL UNIQUE,
  email VARCHAR(255) UNIQUE,
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active','pending','suspended','deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(24) NOT NULL CHECK (role IN ('student','teacher','parent','staff','owner')),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role)
);

CREATE TABLE IF NOT EXISTS student_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  education_track VARCHAR(24) CHECK (education_track IN ('general','azhar')),
  grade VARCHAR(80),
  governorate VARCHAR(80)
);

CREATE TABLE IF NOT EXISTS teacher_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  subject VARCHAR(120),
  grades TEXT,
  qualifications TEXT,
  verification_status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','approved','rejected','suspended')),
  subscription_status VARCHAR(24) NOT NULL DEFAULT 'inactive' CHECK (subscription_status IN ('inactive','active','expired'))
);

CREATE TABLE IF NOT EXISTS parent_student_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  verification_status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','verified','rejected','revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ,
  CHECK (parent_user_id <> student_user_id),
  UNIQUE (parent_user_id, student_user_id)
);

CREATE TABLE IF NOT EXISTS subjects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(140) NOT NULL,
  education_track VARCHAR(24) NOT NULL CHECK (education_track IN ('general','azhar')),
  grade VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS learning_content (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_user_id UUID NOT NULL REFERENCES users(id),
  subject_id UUID REFERENCES subjects(id),
  title VARCHAR(240) NOT NULL,
  content_type VARCHAR(32) NOT NULL CHECK (content_type IN ('video','summary','booklet','worksheet','exam','solution','live_class')),
  description TEXT,
  storage_key TEXT,
  price_coins INTEGER CHECK (price_coins IS NULL OR price_coins >= 0),
  publication_status VARCHAR(24) NOT NULL DEFAULT 'draft' CHECK (publication_status IN ('draft','scheduled','published','rejected','archived')),
  scheduled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  subscription_type VARCHAR(32) NOT NULL CHECK (subscription_type IN ('student_term','teacher_term','subject','other')),
  amount_egp NUMERIC(12,2) NOT NULL CHECK (amount_egp >= 0),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','expired','cancelled','refunded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  subscription_id UUID REFERENCES subscriptions(id),
  provider VARCHAR(60),
  provider_reference VARCHAR(180) UNIQUE,
  amount_egp NUMERIC(12,2) NOT NULL CHECK (amount_egp >= 0),
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','refunded')),
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS coin_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  related_content_id UUID REFERENCES learning_content(id),
  entry_type VARCHAR(32) NOT NULL CHECK (entry_type IN ('purchase','sale_share','platform_fee','teacher_earning','refund','adjustment')),
  amount_coins BIGINT NOT NULL,
  description TEXT,
  reference_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS teacher_view_earnings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_user_id UUID NOT NULL REFERENCES users(id),
  content_id UUID REFERENCES learning_content(id),
  eligible_views BIGINT NOT NULL DEFAULT 0 CHECK (eligible_views >= 0),
  gross_earning_egp NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (gross_earning_egp >= 0),
  review_status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','approved','rejected','paid')),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);

CREATE TABLE IF NOT EXISTS payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_user_id UUID NOT NULL REFERENCES users(id),
  amount_egp NUMERIC(12,2) NOT NULL CHECK (amount_egp > 0),
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','paid','rejected')),
  reference_note TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS discount_coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(80) NOT NULL UNIQUE,
  discount_type VARCHAR(20) NOT NULL CHECK (discount_type IN ('percent','fixed','free')),
  discount_value NUMERIC(12,2) NOT NULL CHECK (discount_value >= 0),
  scope VARCHAR(80) NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  usage_limit INTEGER CHECK (usage_limit IS NULL OR usage_limit > 0),
  usage_count INTEGER NOT NULL DEFAULT 0 CHECK (usage_count >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  CHECK (ends_at >= starts_at)
);

CREATE TABLE IF NOT EXISTS ad_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(180) NOT NULL,
  placement VARCHAR(80) NOT NULL,
  creative_url TEXT,
  destination_url TEXT,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused','ended'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id),
  action VARCHAR(120) NOT NULL,
  target_type VARCHAR(80),
  target_id UUID,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_roles_role ON user_roles(role);
CREATE INDEX IF NOT EXISTS idx_content_teacher_status ON learning_content(teacher_user_id, publication_status);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user_status ON subscriptions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_payments_user_created ON payments(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_user_created ON coin_ledger(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_parent_links_student ON parent_student_links(student_user_id, verification_status);

-- Approved commercial decisions from the project brief; values are stored as
-- configuration seeds and should be changed only with the owner's approval.
CREATE TABLE IF NOT EXISTS platform_settings (
  setting_key VARCHAR(100) PRIMARY KEY,
  setting_value JSONB NOT NULL,
  description TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO platform_settings(setting_key, setting_value, description) VALUES
 ('student_term_subscription_egp', '200'::jsonb, 'اشتراك الطالب الشامل للترم بالجنيه المصري'),
 ('teacher_term_subscription_egp', '500'::jsonb, 'اشتراك المدرس للترم بالجنيه المصري'),
 ('booklet_price_coins', '50'::jsonb, 'سعر المذكرة بالعملة'),
 ('subscribed_teacher_split', '{"platform_percent":60,"teacher_percent":40,"platform_coins":30,"teacher_coins":20}'::jsonb, 'تقسيم سعر المذكرة للمدرس المشترك'),
 ('non_subscribed_teacher_split', '{"platform_percent":50,"teacher_percent":50,"platform_coins":25,"teacher_coins":25}'::jsonb, 'تقسيم سعر المذكرة للمدرس غير المشترك'),
 ('non_subscribed_booklet_publish_fee_coins', '100'::jsonb, 'رسوم نشر المذكرة للمدرس غير المشترك، غير مستردة'),
 ('eligible_views_reward_egp_per_1000', '30'::jsonb, 'مكافأة مبدئية لكل ألف مشاهدة مؤهلة بعد المراجعة')
ON CONFLICT (setting_key) DO NOTHING;


-- Authentication credentials are stored separately from public profile data.
CREATE TABLE IF NOT EXISTS user_credentials (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  password_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
