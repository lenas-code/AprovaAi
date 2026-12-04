import { neon } from '@neondatabase/serverless'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { VercelRequest, VercelResponse } from '@vercel/node'

const sql = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null
const jwks = process.env.NEON_AUTH_JWKS_URL ? createRemoteJWKSet(new URL(process.env.NEON_AUTH_JWKS_URL)) : null
const issuer = process.env.NEON_AUTH_BASE_URL ? new URL(process.env.NEON_AUTH_BASE_URL).origin : null

async function getUser(req: VercelRequest) {
  const header = req.headers.authorization
  if (!header?.toLowerCase().startsWith('bearer ') || !jwks || !issuer) return null
  try {
    const { payload } = await jwtVerify(header.slice(7).trim(), jwks, { issuer })
    return typeof payload.sub === 'string' && payload.sub ? payload.sub : null
  } catch { return null }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Vary', 'Authorization')
  if (!sql || !jwks || !issuer) return res.status(503).json({ error: 'Serviço temporariamente indisponível.' })
  const userId = await getUser(req)
  if (!userId) return res.status(401).json({ error: 'Sessão inválida ou expirada.' })
  const attemptId = typeof req.query.attemptId === 'string' && /^\d+$/.test(req.query.attemptId) ? req.query.attemptId : null
  if (!attemptId) return res.status(400).json({ error: 'Simulado inválido.' })

  try {
    const attempts = await sql`SELECT a.id::text,a.started_at,a.finished_at,a.score,s.title,s.duration_minutes
      FROM simulation_attempts a JOIN simulations s ON s.id=a.simulation_id
      WHERE a.id=${attemptId} AND a.user_id=${userId} LIMIT 1`
    if (!attempts.length) return res.status(404).json({ error: 'Simulado não encontrado.' })
    const attempt = attempts[0]

    if (req.method === 'GET') {
      const questions = await sql`SELECT q.id::text,q.statement,q.difficulty,q.exam_board,q.exam_style,
          t.name AS topic_name,su.name AS subject_name,
          COALESCE((SELECT json_agg(json_build_object('id',o.id::text,'key',o.option_key,'text',o.option_text) ORDER BY o.option_key)
            FROM question_options o WHERE o.question_id=q.id),'[]'::json) AS options,
          sa.selected_option_id::text AS selected_option_id,COALESCE(sa.marked_for_review,FALSE) AS marked_for_review,
          CASE WHEN ${attempt.finished_at}::timestamptz IS NOT NULL THEN
            (SELECT o.id::text FROM question_options o WHERE o.question_id=q.id AND o.is_correct=TRUE LIMIT 1)
            ELSE NULL END AS correct_option_id,
          CASE WHEN ${attempt.finished_at}::timestamptz IS NOT NULL THEN q.explanation ELSE NULL END AS explanation
        FROM simulation_questions sq JOIN questions q ON q.id=sq.question_id
        LEFT JOIN topics t ON t.id=q.topic_id LEFT JOIN subjects su ON su.id=t.subject_id
        LEFT JOIN simulation_answers sa ON sa.attempt_id=${attemptId} AND sa.question_id=q.id
        WHERE sq.simulation_id=(SELECT simulation_id FROM simulation_attempts WHERE id=${attemptId})
        ORDER BY sq.sort_order`
      return res.status(200).json({ attempt, questions: questions.map(q=>({...q,options:typeof q.options==='string'?JSON.parse(q.options):q.options})) })
    }

    if (req.method === 'PATCH') {
      if (attempt.finished_at) return res.status(409).json({ error: 'Este simulado já foi finalizado.' })
      const deadline = new Date(attempt.started_at).getTime() + Number(attempt.duration_minutes) * 60000
      if (Date.now() > deadline) return res.status(409).json({ error: 'O tempo do simulado terminou. Finalize para ver seu resultado.' })
      const questionId = String(req.body?.questionId || '')
      const optionId = req.body?.optionId == null || req.body.optionId === '' ? null : String(req.body.optionId)
      const marked = Boolean(req.body?.markedForReview)
      if (!/^\d+$/.test(questionId) || (optionId !== null && !/^\d+$/.test(optionId))) {
        return res.status(400).json({ error: 'Resposta inválida.' })
      }
      const membership = await sql`SELECT 1 FROM simulation_questions sq
        JOIN simulation_attempts a ON a.simulation_id=sq.simulation_id
        WHERE a.id=${attemptId} AND a.user_id=${userId} AND sq.question_id=${questionId} LIMIT 1`
      if (!membership.length) return res.status(404).json({ error: 'Questão não pertence a este simulado.' })
      if (optionId) {
        const option = await sql`SELECT 1 FROM question_options WHERE id=${optionId} AND question_id=${questionId} LIMIT 1`
        if (!option.length) return res.status(400).json({ error: 'Alternativa inválida para esta questão.' })
      }
      await sql`INSERT INTO simulation_answers(attempt_id,question_id,selected_option_id,marked_for_review,answered_at,updated_at)
        VALUES (${attemptId},${questionId},${optionId},${marked},CASE WHEN ${optionId}::bigint IS NULL THEN NULL ELSE NOW() END,NOW())
        ON CONFLICT(attempt_id,question_id) DO UPDATE SET selected_option_id=EXCLUDED.selected_option_id,
          marked_for_review=EXCLUDED.marked_for_review,answered_at=EXCLUDED.answered_at,updated_at=NOW()`
      return res.status(200).json({ saved: true })
    }

    if (req.method === 'POST') {
      if (attempt.finished_at) return res.status(200).json({ alreadyFinished: true, score: attempt.score })
      const results = await sql`SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE chosen.is_correct=TRUE)::int AS correct
        FROM simulation_questions sq
        LEFT JOIN simulation_answers sa ON sa.attempt_id=${attemptId} AND sa.question_id=sq.question_id
        LEFT JOIN question_options chosen ON chosen.id=sa.selected_option_id AND chosen.question_id=sq.question_id
        WHERE sq.simulation_id=(SELECT simulation_id FROM simulation_attempts WHERE id=${attemptId})`
      const total=Number(results[0]?.total||0), correct=Number(results[0]?.correct||0)
      await sql`UPDATE simulation_attempts SET finished_at=NOW(),score=${correct} WHERE id=${attemptId} AND user_id=${userId}`
      const review = await sql`SELECT q.id::text,q.statement,q.explanation,
          correct.id::text AS correct_option_id,correct.option_key AS correct_key,correct.option_text AS correct_text,
          chosen.option_key AS selected_key,(chosen.id=correct.id) AS is_correct,
          t.name AS topic_name,su.name AS subject_name
        FROM simulation_questions sq JOIN questions q ON q.id=sq.question_id
        JOIN question_options correct ON correct.question_id=q.id AND correct.is_correct=TRUE
        LEFT JOIN simulation_answers sa ON sa.attempt_id=${attemptId} AND sa.question_id=q.id
        LEFT JOIN question_options chosen ON chosen.id=sa.selected_option_id AND chosen.question_id=q.id
        LEFT JOIN topics t ON t.id=q.topic_id LEFT JOIN subjects su ON su.id=t.subject_id
        WHERE sq.simulation_id=(SELECT simulation_id FROM simulation_attempts WHERE id=${attemptId})
        ORDER BY sq.sort_order`
      return res.status(200).json({ total,correct,accuracy:total?Math.round(correct/total*100):0,review })
    }

    res.setHeader('Allow','GET, PATCH, POST')
    return res.status(405).json({ error: 'Método não permitido.' })
  } catch (error) {
    console.error('[student-simulation-attempt]', error)
    return res.status(500).json({ error: 'Não foi possível atualizar o simulado.' })
  }
}
