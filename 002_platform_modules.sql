-- AZ Edu platform modules: idempotent PostgreSQL migration
CREATE TABLE IF NOT EXISTS wallets (
 user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 balance_coins BIGINT NOT NULL DEFAULT 0 CHECK(balance_coins >= 0), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS content_purchases (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), buyer_user_id UUID NOT NULL REFERENCES users(id),
 content_id UUID NOT NULL REFERENCES learning_content(id), price_coins INTEGER NOT NULL CHECK(price_coins >= 0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(buyer_user_id,content_id)
);
CREATE TABLE IF NOT EXISTS lessons (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), teacher_user_id UUID NOT NULL REFERENCES users(id),
 subject_id UUID REFERENCES subjects(id), title VARCHAR(240) NOT NULL, description TEXT,
 education_track VARCHAR(24) CHECK(education_track IN ('general','azhar')), grade VARCHAR(80),
 starts_at TIMESTAMPTZ, duration_minutes INTEGER CHECK(duration_minutes BETWEEN 1 AND 600),
 access_type VARCHAR(20) NOT NULL DEFAULT 'subscribers' CHECK(access_type IN ('subscribers','free','purchased')),
 status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','cancelled')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS exams (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), teacher_user_id UUID NOT NULL REFERENCES users(id),
 lesson_id UUID REFERENCES lessons(id), title VARCHAR(240) NOT NULL,
 duration_minutes INTEGER NOT NULL CHECK(duration_minutes BETWEEN 1 AND 600),
 max_attempts INTEGER NOT NULL DEFAULT 1 CHECK(max_attempts BETWEEN 1 AND 20),
 status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','closed')),
 starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK(ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE TABLE IF NOT EXISTS exam_questions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), exam_id UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
 question_text TEXT NOT NULL, options JSONB NOT NULL CHECK(jsonb_typeof(options)='array' AND jsonb_array_length(options)>=2),
 correct_option_index INTEGER NOT NULL CHECK(correct_option_index>=0), points NUMERIC(8,2) NOT NULL DEFAULT 1 CHECK(points>0),
 CHECK(correct_option_index < jsonb_array_length(options))
);
CREATE TABLE IF NOT EXISTS exam_attempts (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), exam_id UUID NOT NULL REFERENCES exams(id),
 student_user_id UUID NOT NULL REFERENCES users(id), attempt_number INTEGER NOT NULL,
 answers JSONB NOT NULL DEFAULT '{}'::jsonb, score NUMERIC(10,2), max_score NUMERIC(10,2),
 submitted_at TIMESTAMPTZ, started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(exam_id,student_user_id,attempt_number)
);
CREATE TABLE IF NOT EXISTS parent_link_codes (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), student_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 code_hash TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lessons_audience ON lessons(status,education_track,grade,starts_at);
CREATE INDEX IF NOT EXISTS idx_exams_status ON exams(status,starts_at);
CREATE INDEX IF NOT EXISTS idx_attempts_student ON exam_attempts(student_user_id,started_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchases_buyer ON content_purchases(buyer_user_id,created_at DESC);
