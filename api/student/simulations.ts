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

  try {
    if (req.method === 'GET') {
      const [boards, history] = await Promise.all([
        sql`SELECT b.slug,b.name,b.official_url,COUNT(q.id)::int AS available_questions
          FROM exam_boards b LEFT JOIN questions q ON q.exam_board=b.slug AND q.is_published=TRUE
          GROUP BY b.id ORDER BY b.name`,
        sql`SELECT a.id::text AS attempt_id,s.title,a.started_at,a.finished_at,a.score,
            COUNT(sq.question_id)::int AS question_count
          FROM simulation_attempts a JOIN simulations s ON s.id=a.simulation_id
          LEFT JOIN simulation_questions sq ON sq.simulation_id=s.id
          WHERE a.user_id=${userId}
          GROUP BY a.id,s.title ORDER BY a.started_at DESC LIMIT 10`
      ])
      return res.status(200).json({ boards, history })
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST')
      return res.status(405).json({ error: 'Método não permitido.' })
    }
    const board = typeof req.body?.examBoard === 'string' && /^[a-z]+$/.test(req.body.examBoard) ? req.body.examBoard : null
    const requestedCount = Math.min(50, Math.max(5, Math.floor(Number(req.body?.questionCount) || 20)))
    const duration = Math.min(300, Math.max(15, Math.floor(Number(req.body?.durationMinutes) || 60)))
    const boardRows = board
      ? await sql`SELECT name FROM exam_boards WHERE slug=${board} AND is_active=TRUE LIMIT 1`
      : [{ name: 'ENEM e vestibulares' }]
    if (!boardRows.length) return res.status(400).json({ error: 'Instituição inválida.' })

    const questions = await sql`SELECT q.id
      FROM questions q
      WHERE q.is_published=TRUE AND (${board}::text IS NULL OR q.exam_board=${board})
      ORDER BY RANDOM() LIMIT ${requestedCount}`
    if (!questions.length) return res.status(409).json({ error: 'Ainda não há questões suficientes para esse filtro. Escolha outra instituição ou pratique no banco de questões.' })

    const title = 'Simulado ' + boardRows[0].name + ' · ' + questions.length + ' questões'
    const simulation = await sql`INSERT INTO simulations(title,description,duration_minutes,is_published)
      VALUES (${title},'Simulado personalizado gerado a partir do banco de questões autorais e licenciadas.',${duration},FALSE)
      RETURNING id::text AS id`
    const simulationId = simulation[0].id
    for (let i=0;i<questions.length;i++) {
      await sql`INSERT INTO simulation_questions(simulation_id,question_id,sort_order)
        VALUES (${simulationId},${questions[i].id},${i+1}) ON CONFLICT DO NOTHING`
    }
    const attempt = await sql`INSERT INTO simulation_attempts(simulation_id,user_id)
      VALUES (${simulationId},${userId}) RETURNING id::text AS id,started_at`
    return res.status(201).json({
      attemptId: attempt[0].id,
      startedAt: attempt[0].started_at,
      durationMinutes: duration,
      questionCount: questions.length,
      title
    })
  } catch (error) {
    console.error('[student-simulations]', error)
    return res.status(500).json({ error: 'Não foi possível processar o simulado.' })
  }
}
