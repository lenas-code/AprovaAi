import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, Clock3, Flag, Play, RotateCcw } from 'lucide-react'
import { authClient } from '../lib/auth'

type Board = { slug:string; name:string; official_url:string|null; available_questions:number }
type History = { attempt_id:string; title:string; started_at:string; finished_at:string|null; score:number|null; question_count:number }
type Option = { id:string; key:string; text:string }
type Question = { id:string; statement:string; difficulty:string; exam_board:string; exam_style:string|null; topic_name:string|null; subject_name:string|null; options:Option[]; selected_option_id:string|null; marked_for_review:boolean; correct_option_id:string|null; explanation:string|null }
type Attempt = { id:string; started_at:string; finished_at:string|null; score:number|null; title:string; duration_minutes:number }
type Review = { id:string; statement:string; explanation:string|null; correct_option_id:string; correct_key:string; correct_text:string; selected_key:string|null; is_correct:boolean|null; topic_name:string|null; subject_name:string|null }
type Summary = { total:number; correct:number; accuracy:number; review:Review[] }

async function token() {
  const {data,error}=await authClient.token()
  if(error || !data?.token) throw new Error('Sua sessão expirou. Entre novamente.')
  return data.token
}

export default function SimulationCenter({onDashboard}:{onDashboard:()=>void}) {
  const [boards,setBoards]=useState<Board[]>([])
  const [history,setHistory]=useState<History[]>([])
  const [board,setBoard]=useState('')
  const [count,setCount]=useState(20)
  const [duration,setDuration]=useState(60)
  const [attempt,setAttempt]=useState<Attempt|null>(null)
  const [questions,setQuestions]=useState<Question[]>([])
  const [index,setIndex]=useState(0)
  const [summary,setSummary]=useState<Summary|null>(null)
  const [remaining,setRemaining]=useState(0)
  const [loading,setLoading]=useState(true)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')

  const current=questions[index]
  const answered=useMemo(()=>questions.filter(q=>q.selected_option_id).length,[questions])
  const marked=useMemo(()=>questions.filter(q=>q.marked_for_review).length,[questions])

  const loadCatalog=async()=>{
    const access=await token()
    const response=await fetch('/api/student/simulations',{headers:{Authorization:'Bearer '+access}})
    const payload=await response.json()
    if(!response.ok) throw new Error(payload.error||'Não foi possível carregar os simulados.')
    setBoards(payload.boards||[])
    setHistory(payload.history||[])
  }

  useEffect(()=>{let active=true;(async()=>{try{await loadCatalog()}catch(e){if(active)setError(e instanceof Error?e.message:'Erro ao carregar.')}finally{if(active)setLoading(false)}})();return()=>{active=false}},[])

  useEffect(()=>{
    if(!attempt || attempt.finished_at) return
    const update=()=>{const end=new Date(attempt.started_at).getTime()+attempt.duration_minutes*60000;setRemaining(Math.max(0,Math.ceil((end-Date.now())/1000)))}
    update()
    const timer=window.setInterval(update,1000)
    return()=>window.clearInterval(timer)
  },[attempt])

  const openAttempt=async(id:string)=>{
    setBusy(true);setError('');setSummary(null)
    try{
      const access=await token()
      const response=await fetch('/api/student/simulations/'+id,{headers:{Authorization:'Bearer '+access}})
      const payload=await response.json()
      if(!response.ok) throw new Error(payload.error||'Não foi possível abrir o simulado.')
      setAttempt(payload.attempt)
      setQuestions(payload.questions||[])
      setIndex(0)
      if(payload.attempt.finished_at){
        const review=(payload.questions||[]).map((q:Question)=>{const correct=q.options.find(o=>o.id===q.correct_option_id);const selected=q.options.find(o=>o.id===q.selected_option_id);return {id:q.id,statement:q.statement,explanation:q.explanation,correct_option_id:q.correct_option_id||'',correct_key:correct?.key||'—',correct_text:correct?.text||'',selected_key:selected?.key||null,is_correct:!!selected&&selected.id===q.correct_option_id,topic_name:q.topic_name,subject_name:q.subject_name}})
        setSummary({total:payload.questions.length,correct:Number(payload.attempt.score||0),accuracy:payload.questions.length?Math.round(Number(payload.attempt.score||0)/payload.questions.length*100):0,review})
      }
    }catch(e){setError(e instanceof Error?e.message:'Erro ao abrir simulado.')}finally{setBusy(false)}
  }

  const start=async()=>{
    setBusy(true);setError('')
    try{
      const access=await token()
      const response=await fetch('/api/student/simulations',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+access},body:JSON.stringify({examBoard:board||null,questionCount:count,durationMinutes:duration})})
      const payload=await response.json()
      if(!response.ok) throw new Error(payload.error||'Não foi possível iniciar o simulado.')
      await openAttempt(payload.attemptId)
      await loadCatalog()
    }catch(e){setError(e instanceof Error?e.message:'Erro ao iniciar simulado.')}finally{setBusy(false)}
  }

  const save=async(question:Question,optionId:string|null,markedForReview=question.marked_for_review)=>{
    if(!attempt || attempt.finished_at) return
    const access=await token()
    const response=await fetch('/api/student/simulations/'+attempt.id,{method:'PATCH',headers:{'Content-Type':'application/json',Authorization:'Bearer '+access},body:JSON.stringify({questionId:question.id,optionId,markedForReview})})
    const payload=await response.json()
    if(!response.ok) throw new Error(payload.error||'Não foi possível salvar sua resposta.')
  }

  const choose=async(optionId:string)=>{
    if(!current || busy || summary || remaining===0) return
    setQuestions(old=>old.map((q,i)=>i===index?{...q,selected_option_id:optionId}:q))
    setBusy(true);setError('')
    try{await save(current,optionId)}catch(e){setError(e instanceof Error?e.message:'Erro ao salvar resposta.')}finally{setBusy(false)}
  }

  const toggleMark=async()=>{
    if(!current || busy || summary) return
    const next=!current.marked_for_review
    setQuestions(old=>old.map((q,i)=>i===index?{...q,marked_for_review:next}:q))
    setBusy(true)
    try{await save(current,current.selected_option_id,next)}catch(e){setError(e instanceof Error?e.message:'Erro ao marcar questão.')}finally{setBusy(false)}
  }

  const finish=async()=>{
    if(!attempt || summary) return
    if(!window.confirm('Deseja finalizar o simulado? Não será possível alterar as respostas depois.')) return
    setBusy(true);setError('')
    try{
      const access=await token()
      const response=await fetch('/api/student/simulations/'+attempt.id,{method:'POST',headers:{Authorization:'Bearer '+access}})
      const payload=await response.json()
      if(!response.ok) throw new Error(payload.error||'Não foi possível finalizar.')
      setSummary(payload)
      setAttempt(old=>old?{...old,finished_at:new Date().toISOString(),score:payload.correct}:old)
      await loadCatalog()
    }catch(e){setError(e instanceof Error?e.message:'Erro ao finalizar.')}finally{setBusy(false)}
  }

  const backToCatalog=()=>{setAttempt(null);setQuestions([]);setSummary(null);setIndex(0);setError('');void loadCatalog().catch(()=>{})}
  const clock=(seconds:number)=>String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')

  return <main className="student-page">
    <div className="student-header"><div><span className="eyebrow">TREINO COM TEMPO</span><h1>Simulados <span>completos.</span></h1><p>Pratique, salve suas respostas e veja sua análise ao finalizar.</p></div><button className="btn-outline" onClick={onDashboard}><ArrowLeft size={16}/> Painel</button></div>
    {error&&<div className="notice" role="alert">{error}<button onClick={()=>setError('')}>×</button></div>}
    {!attempt ? <div className="dashboard-columns">
      <section className="panel">
        <div className="panel-title"><div><h3>Monte seu simulado</h3><p>As questões são sorteadas do banco disponível. A quantidade pode ser menor se ainda não houver itens suficientes para o filtro.</p></div><BookOpen/></div>
        <label>Instituição<select value={board} onChange={e=>setBoard(e.target.value)}><option value="">Todas as instituições</option>{boards.map(b=><option key={b.slug} value={b.slug}>{b.name} · {b.available_questions} questões disponíveis</option>)}</select></label>
        <label style={{display:'block',marginTop:14}}>Quantidade de questões<select value={count} onChange={e=>setCount(Number(e.target.value))}><option value={5}>5 questões</option><option value={10}>10 questões</option><option value={20}>20 questões</option><option value={30}>30 questões</option><option value={50}>50 questões</option></select></label>
        <label style={{display:'block',marginTop:14}}>Tempo de prova<select value={duration} onChange={e=>setDuration(Number(e.target.value))}><option value={30}>30 minutos</option><option value={60}>1 hora</option><option value={90}>1h30</option><option value={180}>3 horas</option><option value={300}>5 horas</option></select></label>
        <button className="btn-primary" style={{marginTop:20}} disabled={busy||loading} onClick={start}><Play size={16}/>{busy?'Preparando...':'Iniciar simulado'}</button>
        <p className="fine-print">Disponibilidade atual: {boards.reduce((n,b)=>n+b.available_questions,0)} questões autorais e licenciadas no total. Provas históricas oficiais são consultadas nos portais das instituições.</p>
      </section>
      <section className="panel"><div className="panel-title"><div><h3>Seu histórico</h3><p>Simulados iniciados nesta conta</p></div><Clock3/></div>{loading?'Carregando...':history.length===0?<p>Você ainda não iniciou simulados.</p>:history.map(item=><div className="task-row" key={item.attempt_id}><span className="task-check">{item.finished_at?<CheckCircle2 size={15}/>:<Clock3 size={15}/>}</span><span className="task-copy"><b>{item.title}</b><small>{item.question_count} questões · {item.finished_at?'Concluído':'Em andamento'}</small></span><button className="text-button" onClick={()=>openAttempt(item.attempt_id)}>{item.finished_at?'Ver':'Continuar'}</button></div>)}</section>
    </div> : <section className="panel">
      <div className="panel-title"><div><span className="eyebrow">{attempt.title}</span><h3>Questão {index+1} de {questions.length}</h3><p>{current?.subject_name||'Área geral'} · {current?.topic_name||'Conteúdo geral'}</p></div><div className="task-count"><Clock3 size={15}/> {clock(remaining)}</div></div>
      <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:18}}><span className="pill-success">{answered} respondidas</span>{remaining===0&&!summary&&<span className="pill-warning">Tempo encerrado — finalize a prova</span>}<span className="task-count">{questions.length-answered} em branco</span><span className="task-count">{marked} marcadas para revisar</span></div>
      {current&&<><p style={{whiteSpace:'pre-wrap',lineHeight:1.8,fontSize:16,margin:'18px 0'}}>{current.statement}</p><div style={{display:'grid',gap:10}}>{current.options.map(option=><button key={option.id} disabled={!!summary||busy||remaining===0} onClick={()=>choose(option.id)} style={{textAlign:'left',padding:16,borderRadius:12,border:current.selected_option_id===option.id?'2px solid #315eea':'1px solid #dfe3ec',background:current.selected_option_id===option.id?'#eef2ff':'white',color:'#263247'}}><b style={{marginRight:12}}>{option.key}.</b>{option.text}</button>)}</div>{summary&&<div style={{marginTop:16,padding:14,background:'#f4f6fb',borderRadius:12}}><b>Gabarito: {current.correct_option_id?current.options.find(o=>o.id===current.correct_option_id)?.key:'—'}</b><p>{current.explanation}</p></div>}</>}
      <div style={{display:'flex',justifyContent:'space-between',gap:10,flexWrap:'wrap',marginTop:22}}><button className="btn-outline" disabled={index===0} onClick={()=>setIndex(i=>i-1)}>Anterior</button><div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button className="btn-outline" disabled={!!summary||busy||remaining===0} onClick={toggleMark}><Flag size={15}/>{current?.marked_for_review?'Desmarcar':'Revisar depois'}</button><button className="btn-outline" disabled={index===questions.length-1} onClick={()=>setIndex(i=>i+1)}>Próxima <ArrowRight size={15}/></button><button className="btn-primary" disabled={!!summary||busy} onClick={finish}>{busy?'Salvando...':summary?'Finalizado':'Finalizar prova'}</button></div></div>
      {summary&&<div className="panel" style={{marginTop:24}}><span className="eyebrow">RESULTADO</span><h2>{summary.correct} de {summary.total} acertos · {summary.accuracy}%</h2><p>Revise as explicações abaixo para entender os pontos que precisam de reforço.</p>{summary.review.map((item,i)=><div key={item.id} className="task-row" style={{alignItems:'flex-start'}}><span className="task-check">{item.is_correct?<CheckCircle2 size={15}/>:<RotateCcw size={15}/>}</span><div className="task-copy"><b>{i+1}. {item.subject_name||'Questão'} · {item.topic_name||'Geral'}</b><small>Gabarito {item.correct_key}: {item.correct_text}{item.selected_key?' · Sua resposta: '+item.selected_key:' · Em branco'}</small><p>{item.explanation}</p></div></div>)}<button className="btn-primary" onClick={backToCatalog}>Voltar aos simulados</button></div>}
    </section>}
  </main>
}
