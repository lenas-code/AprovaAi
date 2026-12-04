-- AprovaAI: catalogo de vestibulares e metadados do banco de questoes
-- Idempotente: pode ser aplicada mais de uma vez.

ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS exam_board TEXT NOT NULL DEFAULT 'enem',
  ADD COLUMN IF NOT EXISTS exam_year INTEGER,
  ADD COLUMN IF NOT EXISTS exam_phase TEXT,
  ADD COLUMN IF NOT EXISTS question_number INTEGER,
  ADD COLUMN IF NOT EXISTS content_kind TEXT NOT NULL DEFAULT 'original'
    CHECK (content_kind IN ('original','official_reference','licensed')),
  ADD COLUMN IF NOT EXISTS exam_style TEXT;

UPDATE questions SET exam_board = LOWER(exam_board)
WHERE exam_board <> LOWER(exam_board);
ALTER TABLE questions ALTER COLUMN exam_board SET DEFAULT 'enem';

CREATE TABLE IF NOT EXISTS exam_boards (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  official_url TEXT,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS exam_sources (
  id BIGSERIAL PRIMARY KEY,
  exam_board_id BIGINT NOT NULL REFERENCES exam_boards(id) ON DELETE CASCADE,
  exam_year INTEGER,
  exam_name TEXT NOT NULL,
  official_url TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(exam_board_id, exam_year, exam_name)
);

CREATE INDEX IF NOT EXISTS idx_questions_exam_board_year
  ON questions(exam_board, exam_year);
CREATE INDEX IF NOT EXISTS idx_questions_content_kind
  ON questions(content_kind);
CREATE INDEX IF NOT EXISTS idx_questions_published_topic
  ON questions(is_published, topic_id);

INSERT INTO exam_boards (slug,name,official_url,description) VALUES
('enem','ENEM','https://www.gov.br/inep/pt-br/areas-de-atuacao/avaliacao-e-exames-educacionais/enem','Exame Nacional do Ensino Médio'),
('fuvest','FUVEST','https://www.fuvest.br/','Vestibular da Universidade de São Paulo'),
('unicamp','UNICAMP','https://www.comvest.unicamp.br/','Vestibular da Universidade Estadual de Campinas'),
('unesp','UNESP','https://vestibular.unesp.br/','Vestibular da Universidade Estadual Paulista'),
('uerj','UERJ','https://www.vestibular.uerj.br/','Vestibular da Universidade do Estado do Rio de Janeiro'),
('puc','PUC','https://www.pucminas.br/','Vestibulares PUC; consultar o edital da instituição/campus')
ON CONFLICT (slug) DO UPDATE SET
  name=EXCLUDED.name, official_url=EXCLUDED.official_url, description=EXCLUDED.description;

INSERT INTO topics (subject_id,name,description,sort_order)
SELECT s.id,v.name,v.description,v.sort_order
FROM (VALUES
('Linguagens','Gêneros textuais','Leitura de gêneros e funções sociais dos textos.',2),
('Linguagens','Figuras de linguagem','Efeitos de sentido e recursos expressivos.',3),
('Linguagens','Variação linguística','Usos da língua em diferentes contextos.',4),
('Matemática','Funções e gráficos','Relações, funções e interpretação de gráficos.',2),
('Matemática','Estatística e probabilidade','Médias, medidas e eventos aleatórios.',3),
('Matemática','Geometria','Área, volume, escala e relações geométricas.',4),
('Ciências da Natureza','Energia e eletricidade','Transformações de energia e circuitos.',2),
('Ciências da Natureza','Química e ambiente','Reações, materiais e impactos ambientais.',3),
('Ciências da Natureza','Genética e saúde','Hereditariedade, biotecnologia e saúde coletiva.',4),
('Ciências Humanas','Geografia e urbanização','Território, cidades e desigualdades.',2),
('Ciências Humanas','Filosofia e cidadania','Ética, política e pensamento crítico.',3),
('Ciências Humanas','Sociologia e trabalho','Cultura, sociedade e relações de trabalho.',4),
('Redação','Competências e repertório','Planejamento argumentativo e proposta de intervenção.',1)
) AS v(subject_name,name,description,sort_order)
JOIN subjects s ON s.name=v.subject_name
WHERE NOT EXISTS (
  SELECT 1 FROM topics t WHERE t.subject_id=s.id AND t.name=v.name
);

INSERT INTO exam_sources (exam_board_id,exam_year,exam_name,official_url,notes)
SELECT id,NULL,'Portal oficial de provas e informações',official_url,
  'Consulte o portal oficial para provas, editais e gabaritos. As questões autorais do AprovaAI não são transcrições dessas provas.'
FROM exam_boards b
WHERE official_url IS NOT NULL
AND NOT EXISTS (
  SELECT 1 FROM exam_sources es
  WHERE es.exam_board_id=b.id AND es.exam_name='Portal oficial de provas e informações'
);
