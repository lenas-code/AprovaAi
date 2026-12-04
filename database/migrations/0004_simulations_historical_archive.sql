-- AprovaAI 0004: simulados autenticados e índice de provas históricas (2015–2026)
-- Aditiva e idempotente. Não copia enunciados oficiais protegidos.
UPDATE questions SET exam_year=NULL WHERE content_kind='original' AND exam_year IS NOT NULL;

WITH years(exam_year) AS (VALUES (2015),(2016),(2017),(2018),(2019),(2020),(2021),(2022),(2023),(2024),(2025),(2026)),
boards AS (SELECT id,name,official_url FROM exam_boards WHERE is_active=TRUE)
INSERT INTO exam_sources(exam_board_id,exam_year,exam_name,official_url,notes)
SELECT b.id,y.exam_year,b.name || ' — edição ' || y.exam_year,b.official_url,
'Índice de referência da edição. Consulte o portal oficial para localizar cadernos e gabaritos. O registro não significa que o AprovaAI reproduza as questões.'
FROM boards b CROSS JOIN years y
ON CONFLICT(exam_board_id,exam_year,exam_name) DO NOTHING;

CREATE INDEX IF NOT EXISTS simulation_attempts_user_started_idx ON simulation_attempts(user_id,started_at DESC);
CREATE INDEX IF NOT EXISTS simulation_questions_simulation_order_idx ON simulation_questions(simulation_id,sort_order);
CREATE INDEX IF NOT EXISTS simulation_answers_attempt_question_idx ON simulation_answers(attempt_id,question_id);
CREATE INDEX IF NOT EXISTS questions_board_year_published_idx ON questions(exam_board,exam_year,is_published);

INSERT INTO schema_migrations(version) VALUES ('0004_simulations_historical_archive')
ON CONFLICT(version) DO NOTHING;
