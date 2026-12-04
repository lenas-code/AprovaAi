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
  } catch { return null }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Vary', 'Authorization')
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ error: 'Method not allowed' })
  }
  if (!sql || !jwks || !issuer) return res.status(503).json({ error: 'Serviço temporariamente indisponível.' })
  const userId = await authenticatedUser(req)
  if (!userId) return res.status(401).json({ error: 'Sessão inválida ou expirada.' })

  const subjectId = typeof req.query.subjectId === 'string' && /^\d+$/.test(req.query.subjectId) ? Number(req.query.subjectId) : null
  const topicId = typeof req.query.topicId === 'string' && /^\d+$/.test(req.query.topicId) ? Number(req.query.topicId) : null
  const difficulty = typeof req.query.difficulty === 'string' && ['easy','medium','hard'].includes(req.query.difficulty) ? req.query.difficulty : null
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0,120) : ''
  const examBoard = typeof req.query.examBoard === 'string' && /^[a-z]+$/.test(req.query.examBoard) ? req.query.examBoard : null
  const examYear = typeof req.query.examYear === 'string' && /^20\d{2}$/.test(req.query.examYear) ? Number(req.query.examYear) : null
  const contentKind = typeof req.query.contentKind === 'string' && ['original','official_reference','licensed'].includes(req.query.contentKind) ? req.query.contentKind : null
  const limit = Math.min(30,Math.max(1,Number(req.query.limit)||20))
  const offset = Math.max(0,Math.min(10000,Number(req.query.offset)||0))

  try {
    const [subjects,topics,boards,archiveYears,archives,questions,total] = await Promise.all([
      sql`SELECT id::text AS id,name FROM subjects ORDER BY sort_order,name`,
      sql`SELECT id::text AS id,subject_id::text AS subject_id,name FROM topics ORDER BY sort_order,name`,
      sql`SELECT slug,name,official_url FROM exam_boards WHERE is_active=TRUE ORDER BY name`,
      sql`SELECT DISTINCT exam_year FROM exam_sources WHERE exam_year BETWEEN 2015 AND 2026 ORDER BY exam_year DESC`,
      sql`SELECT b.slug AS exam_board,b.name AS exam_name,es.exam_year,es.exam_name AS edition_name,es.official_url,es.notes FROM exam_sources es JOIN exam_boards b ON b.id=es.exam_board_id WHERE es.exam_year BETWEEN 2015 AND 2026 ORDER BY b.name,es.exam_year DESC`,
      sql`SELECT q.id::text AS id,q.statement,q.difficulty,q.source_label,
        q.exam_board,q.exam_year,q.exam_style,q.content_kind,
        q.topic_id::text AS topic_id,t.name AS topic_name,
        s.id::text AS subject_id,s.name AS subject_name,
        COALESCE((SELECT json_agg(json_build_object('id',qo.id::text,'key',qo.option_key,'text',qo.option_text) ORDER BY qo.option_key)
          FROM question_options qo WHERE qo.question_id=q.id),'[]'::json) AS options,
        EXISTS(SELECT 1 FROM question_attempts qa WHERE qa.question_id=q.id AND qa.user_id=${userId}) AS already_answered
      FROM questions q LEFT JOIN topics t ON t.id=q.topic_id LEFT JOIN subjects s ON s.id=t.subject_id
      WHERE q.is_published=TRUE
        AND (${subjectId}::bigint IS NULL OR t.subject_id=${subjectId})
        AND (${topicId}::bigint IS NULL OR q.topic_id=${topicId})
        AND (${difficulty}::text IS NULL OR q.difficulty=${difficulty})
        AND (${search}::text='' OR q.statement ILIKE ${'%'+search+'%'})
        AND (${examBoard}::text IS NULL OR q.exam_board=${examBoard})
        AND (${examYear}::int IS NULL OR q.exam_year=${examYear})
        AND (${contentKind}::text IS NULL OR q.content_kind=${contentKind})
      ORDER BY q.created_at DESC,q.id DESC LIMIT ${limit} OFFSET ${offset}`,
      sql`SELECT COUNT(*)::int AS total FROM questions q LEFT JOIN topics t ON t.id=q.topic_id
      WHERE q.is_published=TRUE
        AND (${subjectId}::bigint IS NULL OR t.subject_id=${subjectId})
        AND (${topicId}::bigint IS NULL OR q.topic_id=${topicId})
        AND (${difficulty}::text IS NULL OR q.difficulty=${difficulty})
        AND (${search}::text='' OR q.statement ILIKE ${'%'+search+'%'})
        AND (${examBoard}::text IS NULL OR q.exam_board=${examBoard})
        AND (${examYear}::int IS NULL OR q.exam_year=${examYear})
        AND (${contentKind}::text IS NULL OR q.content_kind=${contentKind})`
    ])
    return res.status(200).json({
      subjects,topics,boards,archives,years:archiveYears.map(row=>Number(row.exam_year)),total:Number(total[0]?.total||0),limit,offset,
      questions:questions.map(row=>({...row,options:typeof row.options==='string'?JSON.parse(row.options):row.options}))
    })
  } catch(error) {
    console.error('[student-questions]',error)
    return res.status(500).json({error:'Não foi possível carregar as questões.'})
  }
}
