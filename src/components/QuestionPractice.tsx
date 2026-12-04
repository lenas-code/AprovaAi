import { useEffect, useState } from 'react'
import { ArrowRight, BookOpen } from 'lucide-react'
import { authClient } from '../lib/auth'

type Question = {
  id: string
  statement: string
  difficulty: string
  source_label: string
  exam_board: string
  exam_year: number | null
  exam_style: string | null
  content_kind: string
  topic_id: string | null
  topic_name: string | null
  subject_id: string | null
  subject_name: string | null
  options: { id: string; key: string; text: string }[]
  already_answered: boolean
}
type Filters = { boards: {slug:string;name:string;official_url:string|null}[]; archives: {exam_board:string;exam_name:string;exam_year:number;edition_name:string;official_url:string;notes:string|null}[]; years:number[]; total:number; subjects: { id: string; name: string }[]; topics: { id: string; subject_id: string; name: string }[]; questions: Question[] }
type Result = { correct: boolean; correctOptionId: string; explanation: string }

export default function QuestionPractice({ onDashboard }: { onDashboard: () => void }) {
  const [data, setData] = useState<Filters>({ boards: [], archives: [], years: [], total: 0, subjects: [], topics: [], questions: [] })
  const [subjectId, setSubjectId] = useState('')
  const [topicId, setTopicId] = useState('')
  const [difficulty, setDifficulty] = useState('')
  const [search, setSearch] = useState('')
  const [examBoard, setExamBoard] = useState('')
  const [examYear, setExamYear] = useState('')
  const [contentKind, setContentKind] = useState('')
  const [index, setIndex] = useState(0)
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [startedAt, setStartedAt] = useState(Date.now())
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      setError('')
      try {
        const { data: tokenData } = await authClient.token()
        if (!tokenData?.token) throw new Error('Sua sessão expirou. Entre novamente.')
        const params = new URLSearchParams()
        if (subjectId) params.set('subjectId', subjectId)
        if (topicId) params.set('topicId', topicId)
        if (difficulty) params.set('difficulty', difficulty)
        if (search.trim()) params.set('search', search.trim())
        if (examBoard) params.set('examBoard', examBoard)
        if (examYear) params.set('examYear', examYear)
        if (contentKind) params.set('contentKind', contentKind)
        params.set('limit','20')
        params.set('offset',String(offset))
        const response = await fetch('/api/student/questions?' + params.toString(), {
          headers: { Authorization: 'Bearer ' + tokenData.token }
        })
        const payload = await response.json()
        if (!response.ok) throw new Error(payload.error || 'Não foi possível carregar as questões.')
        if (active) {
          setData(payload)
          setIndex(0)
          setSelected('')
          setResult(null)
          setStartedAt(Date.now())
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Erro ao carregar questões.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [subjectId, topicId, difficulty, search, examBoard, examYear, contentKind, offset])

  useEffect(() => { setOffset(0) }, [subjectId, topicId, difficulty, search, examBoard, examYear, contentKind])

  const current = data.questions[index]
  const submit = async () => {
    if (!current || !selected || result) return
    setSending(true)
    setError('')
    try {
      const { data: tokenData } = await authClient.token()
      if (!tokenData?.token) throw new Error('Sua sessão expirou. Entre novamente.')
      const response = await fetch('/api/student/answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokenData.token },
        body: JSON.stringify({
          questionId: current.id,
          optionId: selected,
          elapsedSeconds: Math.floor((Date.now() - startedAt) / 1000)
        })
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Não foi possível registrar sua resposta.')
      setResult(payload)
      setData(old => ({ ...old, questions: old.questions.map(q => q.id === current.id ? { ...q, already_answered: true } : q) }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar resposta.')
    } finally {
      setSending(false)
    }
  }
  const next = () => {
    setIndex(i => (i + 1) % data.questions.length)
    setSelected('')
    setResult(null)
    setStartedAt(Date.now())
  }

  return <main className="student-page">
    <div className="student-header">
      <div><span className="eyebrow">PRÁTICA INTELIGENTE</span><h1>Banco de <span>questões.</span></h1><p>Pratique, confira o feedback e acompanhe sua evolução.</p></div>
      <button className="btn-outline" onClick={onDashboard}>Voltar ao painel</button>
    </div>
    <section className="panel" style={{ marginBottom: 24 }}>
      <div className="panel-title"><div><h3>Encontre uma questão</h3><p>Filtre por instituição, ano, área, assunto e dificuldade. {data.total} questões encontradas.</p></div></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 12 }}>
        <label>Área<select value={subjectId} onChange={e => { setSubjectId(e.target.value); setTopicId('') }}><option value="">Todas as áreas</option>{data.subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Assunto<select value={topicId} onChange={e => setTopicId(e.target.value)}><option value="">Todos os assuntos</option>{data.topics.filter(t => !subjectId || t.subject_id === subjectId).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <label>Instituição<select value={examBoard} onChange={e => setExamBoard(e.target.value)}><option value="">Todas</option>{data.boards.map(b=><option key={b.slug} value={b.slug}>{b.name}</option>)}</select></label>
        <label>Ano<select value={examYear} onChange={e=>setExamYear(e.target.value)}><option value="">Todos</option>{data.years.map(year=><option key={year} value={year}>{year}</option>)}</select></label>
        <label>Tipo<select value={contentKind} onChange={e=>setContentKind(e.target.value)}><option value="">Todos</option><option value="original">Autoral</option><option value="licensed">Licenciada</option><option value="official_reference">Referência oficial</option></select></label>
        <label>Dificuldade<select value={difficulty} onChange={e => setDifficulty(e.target.value)}><option value="">Todas</option><option value="easy">Fácil</option><option value="medium">Média</option><option value="hard">Difícil</option></select></label>
        <label>Buscar<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar no enunciado" /></label>
      </div>
      {examBoard && data.boards.find(b=>b.slug===examBoard)?.official_url && <p style={{marginTop:14,fontSize:13}}>Portal oficial: <a href={data.boards.find(b=>b.slug===examBoard)?.official_url || '#'} target="_blank" rel="noreferrer">consultar provas e editais de {data.boards.find(b=>b.slug===examBoard)?.name}</a></p>}
      <div style={{marginTop:18,borderTop:'1px solid #e7eaf0',paddingTop:14}}><b>Provas antigas oficiais (2015–2026)</b><p style={{fontSize:13,marginTop:4}}>Abra a edição no site da instituição para consultar os cadernos e gabaritos originais.</p><div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:10}}>{data.archives.filter(a=>!examBoard||a.exam_board===examBoard).map(a=><a key={a.exam_board+'-'+a.exam_year} href={a.official_url} target="_blank" rel="noreferrer" style={{border:'1px solid #dfe3ec',borderRadius:9,padding:'7px 10px',fontSize:13,textDecoration:'none'}}>{a.exam_name} {a.exam_year} ↗</a>)}</div></div>
    </section>
    {loading ? <section className="panel">Carregando questões...</section> : !current ? <section className="panel"><BookOpen size={28}/><h3>Nenhuma questão publicada ainda</h3><p>Os filtros e o sistema de correção já estão conectados. Quando questões forem publicadas no banco, elas aparecerão aqui.</p></section> : <section className="panel">
      <div className="panel-title"><div><span className="eyebrow">QUESTÃO {index + 1} DE {data.questions.length}</span><h3>{current.subject_name || 'Questão'} · {current.topic_name || 'Geral'}</h3><p>{current.source_label} · {current.exam_year || 'Sem ano'} · {current.difficulty === 'easy' ? 'Fácil' : current.difficulty === 'hard' ? 'Difícil' : 'Média'}</p></div><span className="task-count">{current.exam_style || current.exam_board.toUpperCase()} · {current.already_answered ? 'Já respondida' : 'Nova'}</span></div>
      <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.8, margin: '22px 0' }}>{current.statement}</p>
      <div style={{ display: 'grid', gap: 10 }}>{current.options.map(option => <button key={option.id} disabled={!!result || sending} onClick={() => setSelected(option.id)} style={{ textAlign: 'left', padding: 16, borderRadius: 12, border: selected === option.id ? '2px solid #315eea' : '1px solid #dfe3ec', background: result?.correctOptionId === option.id ? '#e8f7ee' : selected === option.id ? '#eef2ff' : 'white', color: '#263247', cursor: 'pointer' }}><b style={{ marginRight: 12 }}>{option.key}.</b>{option.text}</button>)}</div>
      {result && <div style={{ marginTop: 18, padding: 16, borderRadius: 12, background: result.correct ? '#e8f7ee' : '#fff4e5' }}><b>{result.correct ? 'Resposta correta!' : 'Resposta incorreta.'}</b><p style={{ marginTop: 8 }}>{result.explanation}</p></div>}
      <div style={{ display: 'flex', gap: 12, marginTop: 22, flexWrap: 'wrap' }}>
        {!result ? <button className="btn-primary" disabled={!selected || sending} onClick={submit}>{sending ? 'Registrando...' : 'Confirmar resposta'} <ArrowRight size={16}/></button> : <button className="btn-primary" onClick={next}>Próxima questão <ArrowRight size={16}/></button>}
        <button className="btn-outline" onClick={onDashboard}>Ver meu desempenho</button>
      </div>
    </section>}
    {!loading && data.total>0 && <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,marginTop:16,marginBottom:16}}><span className="muted">Exibindo {offset+1}–{Math.min(offset+data.questions.length,data.total)} de {data.total}</span><div style={{display:'flex',gap:8}}><button className="btn-outline" disabled={offset===0||loading} onClick={()=>setOffset(v=>Math.max(0,v-20))}>Anterior</button><button className="btn-outline" disabled={offset+data.questions.length>=data.total||loading} onClick={()=>setOffset(v=>v+20)}>Próxima página</button></div></div>}
    {error && <div className="notice" role="alert">{error}<button onClick={() => setError('')}>×</button></div>}
  </main>
}
