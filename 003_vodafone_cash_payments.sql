-- AZ Edu: manual Vodafone Cash payment requests (owner verifies transfers manually)
CREATE TABLE IF NOT EXISTS payment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  plan_type VARCHAR(24) NOT NULL CHECK (plan_type IN ('student_term','teacher_term')),
  amount_egp NUMERIC(12,2) NOT NULL CHECK (amount_egp > 0),
  sender_phone VARCHAR(32) NOT NULL,
  transaction_reference VARCHAR(120) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  owner_note TEXT,
  reviewed_by UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (transaction_reference)
);
CREATE INDEX IF NOT EXISTS idx_payment_requests_user ON payment_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_requests_status ON payment_requests(status, created_at DESC);
INSERT INTO platform_settings(setting_key,setting_value,description) VALUES
 ('vodafone_cash_number','""'::jsonb,'رقم فودافون كاش الذي يستقبل التحويلات؛ يضبطه المالك من لوحة الإدارة')
ON CONFLICT(setting_key) DO NOTHING;
