-- AprovaAI migration 0002: complete study planning and simulation persistence.
-- Additive and idempotent. Existing tables and records are preserved.
CREATE TABLE IF NOT EXISTS study_plans (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT 'Meu plano de estudos',
  target_exam TEXT NOT NULL DEFAULT 'ENEM',
  exam_date DATE,
  available_days JSONB NOT NULL DEFAULT '[]'::jsonb,
  available_hours JSONB NOT NULL DEFAULT '{}'::jsonb,
  selected_subject_ids BIGINT[] NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS study_plans_user_active_idx ON study_plans(user_id, is_active);

CREATE TABLE IF NOT EXISTS simulation_answers (
  id BIGSERIAL PRIMARY KEY,
  attempt_id BIGINT NOT NULL REFERENCES simulation_attempts(id) ON DELETE CASCADE,
  question_id BIGINT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  selected_option_id BIGINT REFERENCES question_options(id) ON DELETE SET NULL,
  marked_for_review BOOLEAN NOT NULL DEFAULT FALSE,
  answered_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(attempt_id, question_id)
);
CREATE INDEX IF NOT EXISTS simulation_answers_attempt_idx ON simulation_answers(attempt_id);

CREATE TABLE IF NOT EXISTS lessons (
  id BIGSERIAL PRIMARY KEY,
  topic_id BIGINT REFERENCES topics(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  summary TEXT,
  content_markdown TEXT NOT NULL DEFAULT '',
  estimated_minutes INTEGER NOT NULL DEFAULT 10 CHECK (estimated_minutes > 0),
  source_label TEXT NOT NULL DEFAULT 'Conteúdo próprio',
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS lessons_topic_published_idx ON lessons(topic_id, is_published);

CREATE TABLE IF NOT EXISTS app_roles (
  user_id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('student','admin')),
  granted_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS app_roles_role_idx ON app_roles(role);

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO schema_migrations(version) VALUES ('0002_study_simulation_lessons_roles')
ON CONFLICT (version) DO NOTHING;

CREATE INDEX IF NOT EXISTS question_attempts_user_created_idx ON question_attempts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS essays_user_created_idx ON essays(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS study_tasks_user_date_idx ON study_tasks(user_id, scheduled_for);
CREATE INDEX IF NOT EXISTS tutor_conversations_user_updated_idx ON tutor_conversations(user_id, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_payment_unique_idx ON payments(provider_payment_id) WHERE provider_payment_id IS NOT NULL;
