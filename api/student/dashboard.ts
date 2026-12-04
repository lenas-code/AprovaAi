import { neon } from '@neondatabase/serverless'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { VercelRequest, VercelResponse } from '@vercel/node'

const databaseUrl = process.env.DATABASE_URL
const jwksUrl = process.env.NEON_AUTH_JWKS_URL
const authBaseUrl = process.env.NEON_AUTH_BASE_URL

const sql = databaseUrl ? neon(databaseUrl) : null
const jwks = jwksUrl ? createRemoteJWKSet(new URL(jwksUrl)) : null
const issuer = authBaseUrl ? new URL(authBaseUrl).origin : null

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Vary', 'Authorization')

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ error: 'Method not allowed' })
  }

  if (!sql || !jwks || !issuer) {
    return res.status(503).json({ error: 'Serviço temporariamente indisponível.' })
  }

  const authorization = req.headers.authorization
  if (!authorization?.toLowerCase().startsWith('bearer ')) {
    return res.status(401).json({ error: 'Autenticação necessária.' })
  }

  let userId: string
  try {
    const token = authorization.slice(7).trim()
    const { payload } = await jwtVerify(token, jwks, { issuer })
    if (typeof payload.sub !== 'string' || !payload.sub) {
      return res.status(401).json({ error: 'Sessão inválida.' })
    }
    userId = payload.sub
  } catch {
    return res.status(401).json({ error: 'Sessão inválida ou expirada.' })
  }

  try {
    const [totals, subjectRows, taskRows, essayRows, simulationRows] = await Promise.all([
      sql`SELECT
        COUNT(*)::int AS questions_answered,
        COUNT(*) FILTER (WHERE is_correct)::int AS correct_answers,
        COALESCE(SUM(elapsed_seconds), 0)::int AS study_seconds
      FROM question_attempts
      WHERE user_id = ${userId}`,
      sql`SELECT
        s.id::text AS id,
        s.name,
        COUNT(qa.id)::int AS answered,
        COUNT(qa.id) FILTER (WHERE qa.is_correct)::int AS correct
      FROM subjects s
      LEFT JOIN topics t ON t.subject_id = s.id
      LEFT JOIN questions q ON q.topic_id = t.id AND q.is_published = TRUE
      LEFT JOIN question_attempts qa ON qa.question_id = q.id AND qa.user_id = ${userId}
      GROUP BY s.id, s.name, s.sort_order
      ORDER BY s.sort_order`,
      sql`SELECT
        st.id::text AS id,
        st.title,
        st.scheduled_for::text AS scheduled_for,
        st.duration_minutes,
        st.completed_at,
        s.name AS subject_name
      FROM study_tasks st
      LEFT JOIN subjects s ON s.id = st.subject_id
      WHERE st.user_id = ${userId}
        AND st.scheduled_for >= CURRENT_DATE - INTERVAL '7 days'
      ORDER BY st.scheduled_for ASC, st.id ASC
      LIMIT 8`,
      sql`SELECT id::text AS id, title, theme, status, created_at
      FROM essays
      WHERE user_id = ${userId}
      ORDER BY created_at DESC
      LIMIT 3`,
      sql`SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE finished_at IS NOT NULL)::int AS completed
      FROM simulation_attempts
      WHERE user_id = ${userId}`
    ])

    const summary = totals[0] ?? { questions_answered: 0, correct_answers: 0, study_seconds: 0 }
    const answered = Number(summary.questions_answered ?? 0)
    const correct = Number(summary.correct_answers ?? 0)

    return res.status(200).json({
      student: { id: userId },
      stats: {
        questionsAnswered: answered,
        correctAnswers: correct,
        accuracy: answered ? Math.round((correct / answered) * 100) : 0,
        studySeconds: Number(summary.study_seconds ?? 0),
        simulations: Number(simulationRows[0]?.total ?? 0),
        completedSimulations: Number(simulationRows[0]?.completed ?? 0)
      },
      subjects: subjectRows.map((row) => ({
        id: row.id,
        name: row.name,
        answered: Number(row.answered),
        accuracy: Number(row.answered) ? Math.round((Number(row.correct) / Number(row.answered)) * 100) : 0
      })),
      tasks: taskRows.map((row) => ({
        id: row.id,
        title: row.title,
        subject: row.subject_name ?? 'Estudos',
        date: row.scheduled_for,
        durationMinutes: row.duration_minutes,
        completed: Boolean(row.completed_at)
      })),
      essays: essayRows,
      updatedAt: new Date().toISOString()
    })
  } catch (error) {
    console.error('[student-dashboard]', error)
    return res.status(500).json({ error: 'Não foi possível carregar seu painel.' })
  }
}
