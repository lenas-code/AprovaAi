import { neon } from '@neondatabase/serverless'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { VercelRequest, VercelResponse } from '@vercel/node'

const sql = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null
const jwks = process.env.NEON_AUTH_JWKS_URL ? createRemoteJWKSet(new URL(process.env.NEON_AUTH_JWKS_URL)) : null
const issuer = process.env.NEON_AUTH_BASE_URL ? new URL(process.env.NEON_AUTH_BASE_URL).origin : null

async function authenticatedUser(req: VercelRequest) {
  const header = req.headers.authorization
  if (!header?.toLowerCase().startsWith('bearer ') || !jwks || !issuer) return null
  try {
    const { payload } = await jwtVerify(header.slice(7).trim(), jwks, { issuer })
    return typeof payload.sub === 'string' && payload.sub ? payload.sub : null
  } catch {
    return null
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method not allowed' })
  }
  if (!sql || !jwks || !issuer) return res.status(503).json({ error: 'Serviço temporariamente indisponível.' })
  const userId = await authenticatedUser(req)
  if (!userId) return res.status(401).json({ error: 'Sessão inválida ou expirada.' })

  const questionId = Number(req.body?.questionId)
  const optionId = Number(req.body?.optionId)
  const elapsedSeconds = Math.min(7200, Math.max(0, Math.floor(Number(req.body?.elapsedSeconds) || 0)))
  if (!Number.isSafeInteger(questionId) || questionId < 1 || !Number.isSafeInteger(optionId) || optionId < 1) {
    return res.status(400).json({ error: 'Selecione uma alternativa válida.' })
  }

  try {
    const rows = await sql`SELECT
      q.id,
      q.explanation,
      correct_option.id::text AS correct_option_id,
      (selected_option.id IS NOT NULL AND selected_option.is_correct) AS is_correct
    FROM questions q
    JOIN question_options selected_option
      ON selected_option.question_id = q.id AND selected_option.id = ${optionId}
    JOIN question_options correct_option
      ON correct_option.question_id = q.id AND correct_option.is_correct = TRUE
    WHERE q.id = ${questionId} AND q.is_published = TRUE
    LIMIT 1`
    if (!rows.length) return res.status(404).json({ error: 'Questão ou alternativa não encontrada.' })

    const result = rows[0]
    await sql`INSERT INTO question_attempts (user_id, question_id, selected_option_id, is_correct, elapsed_seconds)
      VALUES (${userId}, ${questionId}, ${optionId}, ${Boolean(result.is_correct)}, ${elapsedSeconds})`

    return res.status(200).json({
      correct: Boolean(result.is_correct),
      correctOptionId: result.correct_option_id,
      explanation: result.explanation || 'Continue praticando para consolidar esse conteúdo.'
    })
  } catch (error) {
    console.error('[student-answer]', error)
    return res.status(500).json({ error: 'Não foi possível registrar sua resposta.' })
  }
}
