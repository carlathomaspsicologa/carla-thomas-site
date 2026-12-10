/* ===== Projeção financeira completa (v2 · nov/2026) ===== */
var PJ_MESES=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
var PJ_FREQ={semanal:'Semanal','3xmes':'3x ao mês',quinzenal:'Quinzenal',mensal:'Mensal'};
var PJ_DIAS=['dom','seg','ter','qua','qui','sex','sáb'];
function pacRotulo(p){ return p? ((p.codigo? p.codigo+' · ' : '')+(p.nome||'')+(p.inativo?' (inativo)':'')) : '(paciente removido)'; }
function pjMesStr(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');}
function pjValida(c){return c.status!=='cancelada' && c.status!=='faltou';}
function pjDiaSemana(p){
  const cs=state.consultas.filter(c=>c.pacienteId===p.id && pjValida(c)).sort((a,b)=>a.data<b.data?-1:1).slice(-8);
  if(!cs.length) return null;
  const cont={}; cs.forEach(c=>{const d=new Date(c.data+'T12:00').getDay(); cont[d]=(cont[d]||0)+1;});
  const [dia,n]=Object.entries(cont).sort((a,b)=>b[1]-a[1])[0];
  return n>=Math.ceil(cs.length/2) ? Number(dia) : null; // só considera dia fixo quando ele se repete
}
function pjOcorrencias(diaSemana,mesStr){
  const [a,m]=mesStr.split('-').map(Number); let n=0;
  for(let d=1; d<=new Date(a,m,0).getDate(); d++){ if(new Date(a,m-1,d).getDay()===diaSemana) n++; }
  return n;
}
function pjSessoesFrequencia(p,mesStr){
  const f=p.frequencia||'semanal', dia=pjDiaSemana(p);
  const semanas = dia==null ? 4 : pjOcorrencias(dia,mesStr);
  if(f==='semanal') return semanas;
  if(f==='quinzenal') return Math.round(semanas/2);
  if(f==='3xmes') return 3;
  if(f==='mensal') return 1;
  return 0;
}
function pjAtivo(p,hoje){
  if(p.inativo) return false;
  const lim=addDaysStr(hoje,-45);
  return state.consultas.some(c=>c.pacienteId===p.id && pjValida(c) && c.data>=lim);
}
function pjTaxaPresenca(hoje){
  const lim=addDaysStr(hoje,-90);
  const pass=state.consultas.filter(c=>c.data<hoje && c.data>=lim);
  if(pass.length<5) return 1;
  return pass.filter(pjValida).length/pass.length;
}
function pjGastosMes(mesStr,mesAtual){
  // fixas: usa o lançamento do mês; se não houver, repete o último valor
  // (só para contas sem lançamentos futuros — parcelas terminam no último lançamento)
  const porDesc={};
  state.gastos.filter(g=>g.tipo==='fixa').forEach(g=>{const k=(g.descricao||'').trim().toLowerCase(); (porDesc[k]=porDesc[k]||[]).push(g);});
  let fixos=0; const itens=[];
  Object.values(porDesc).forEach(lista=>{
    lista.sort((a,b)=>a.data<b.data?-1:1);
    const doMes=lista.filter(g=>g.data.slice(0,7)===mesStr);
    let v=0, origem='';
    if(doMes.length){ v=doMes.reduce((s,g)=>s+(Number(g.valor)||0),0); origem='lançado'; }
    else {
      const ultimo=lista[lista.length-1], ultimoMes=ultimo.data.slice(0,7);
      const anteriores=lista.filter(g=>g.data.slice(0,7)<mesStr);
      const [ua,um]=mesAtual.split('-').map(Number); const lim2=new Date(ua,um+1,1); const limStr=lim2.getFullYear()+'-'+String(lim2.getMonth()+1).padStart(2,'0');
      const ehParcela = ultimoMes>=limStr; // lançado 2+ meses à frente = série com fim definido (parcelas)
      if(anteriores.length && !ehParcela && mesStr>mesAtual){ v=Number(anteriores[anteriores.length-1].valor)||0; origem='repetido'; }
    }
    if(v){ fixos+=v; itens.push({descricao:lista[0].descricao,valor:v,origem}); }
  });
  const variaveis=state.gastos.filter(g=>g.tipo!=='fixa' && g.data.slice(0,7)===mesStr).reduce((s,g)=>s+(Number(g.valor)||0),0);
  return {fixos,variaveis,total:fixos+variaveis,itens};
}
function pjReceitaMes(mesStr,mesAtual,taxa,hoje){
  const cs=state.consultas.filter(c=>c.data.slice(0,7)===mesStr);
  const validas=cs.filter(pjValida);
  const agendado=validas.reduce((s,c)=>s+consultaValor(c),0);
  const recebido=cs.filter(c=>c.pago).reduce((s,c)=>s+consultaValor(c),0);
  const extras=state.receitasExtra.filter(r=>(r.data||'').slice(0,7)===mesStr).reduce((s,r)=>s+(Number(r.valor)||0),0);
  const porPac=[];
  state.pacientes.forEach(p=>{
    const doPac=validas.filter(c=>c.pacienteId===p.id);
    const nAg=doPac.length, vAg=doPac.reduce((s,c)=>s+consultaValor(c),0);
    let n=nAg, v=vAg;
    if(mesStr>mesAtual && pjAtivo(p,hoje)){
      const nF=pjSessoesFrequencia(p,mesStr);
      if(nF>nAg){ n=nF; v=vAg+(nF-nAg)*(Number(p.valor)||0); }
    }
    if(n||pjAtivo(p,hoje)) porPac.push({p,nAg,n,v,ativo:pjAtivo(p,hoje)});
  });
  const cheia=(mesStr<mesAtual ? agendado : porPac.reduce((s,x)=>s+x.v,0))+extras;
  // realista: só desconta faltas/cancelamentos do que ainda não aconteceu
  let realista=cheia;
  if(mesStr>mesAtual) realista=cheia*taxa;
  else if(mesStr===mesAtual){
    const jaFoi=validas.filter(c=>c.data<hoje).reduce((s,c)=>s+consultaValor(c),0);
    realista=jaFoi+(cheia-extras-jaFoi)*taxa+extras;
  }
  return {agendado,recebido,extras,cheia,realista,porPac,sessoes:porPac.reduce((s,x)=>s+x.n,0)};
}
function renderProjecaoAnual(){
  const sel=document.getElementById('anualAno');
  if(!sel) return;
  const hoje=todayStr(), mesAtual=hoje.slice(0,7);
  if(!sel.options.length){
    const anos=new Set(state.consultas.map(c=>(c.data||'').slice(0,4)).filter(Boolean));
    anos.add(String(new Date().getFullYear())); anos.add(String(new Date().getFullYear()+1));
    sel.innerHTML=[...anos].sort().map(a=>`<option value="${a}" ${a===String(new Date().getFullYear())?'selected':''}>${a}</option>`).join('');
  }
  const ano=sel.value||String(new Date().getFullYear());
  const taxa=pjTaxaPresenca(hoje);
  const ativos=state.pacientes.filter(p=>pjAtivo(p,hoje));
  // indicadores do próximo mês
  const prox=new Date(); prox.setDate(1); prox.setMonth(prox.getMonth()+1); const proxStr=pjMesStr(prox);
  const rProx=pjReceitaMes(proxStr,mesAtual,taxa,hoje), gProx=pjGastosMes(proxStr,mesAtual);
  const sessSemana=ativos.reduce((s,p)=>s+({semanal:1,quinzenal:.5,'3xmes':.75,mensal:.25}[p.frequencia||'semanal']||0),0);
  const ticket=ativos.length? ativos.reduce((s,p)=>s+(Number(p.valor)||0),0)/ativos.length : 0;
  const equilibrio=ticket? Math.ceil(gProx.total/ticket) : 0;
  const meta=window.PJ_META_SEMANA||12;
  const receitaMeta=meta*ticket*4.33;
  const cor=v=>v>=0?'var(--good)':'var(--danger)';
  const stat=(v,l,sub,c)=>`<div class="stat"><div class="num" ${c?`style="color:${c}"`:''}>${v}</div><div class="lbl">${l}</div>${sub?`<div style="font-size:11px;color:var(--muted);margin-top:2px">${sub}</div>`:''}</div>`;
  let html=`<h3 style="margin:0 0 4px">Próximo mês · ${PJ_MESES[prox.getMonth()]}</h3>
  <p style="margin:0 0 12px;font-size:13px;color:var(--muted)">Previsão pela frequência e valor de cada paciente ativo, somada ao que já está agendado.</p>
  <div class="stats" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:18px">
    ${stat(BRL(rProx.cheia),'Faturamento previsto',rProx.sessoes+' sessões')}
    ${stat(BRL(rProx.realista),'Previsão realista',Math.round(taxa*100)+'% de presença (90 dias)')}
    ${stat(BRL(gProx.total),'Gastos previstos',BRL(gProx.fixos)+' fixos')}
    ${stat(BRL(rProx.realista-gProx.total),'Resultado previsto',rProx.realista?Math.round((rProx.realista-gProx.total)/rProx.realista*100)+'% de margem':'',cor(rProx.realista-gProx.total))}
    ${stat(ativos.length+' · '+sessSemana.toFixed(1).replace('.',','),'Pacientes · sessões/semana','ticket médio '+BRL(ticket))}
    ${stat(equilibrio+' sessões','Ponto de equilíbrio','por mês, para cobrir os gastos')}
    ${stat(BRL(receitaMeta),'Com a meta de '+meta+'/semana','mesmo ticket médio')}
  </div>`;
  // tabela anual
  let linhas='', acum=0, tot={cheia:0,real:0,rec:0,fix:0,vari:0,res:0};
  for(let m=0;m<12;m++){
    const ms=ano+'-'+String(m+1).padStart(2,'0');
    const r=pjReceitaMes(ms,mesAtual,taxa,hoje), g=pjGastosMes(ms,mesAtual);
    const base = ms<mesAtual ? r.agendado+r.extras : r.realista;
    const res=base-g.total; acum+=res;
    tot.cheia+=r.cheia; tot.real+=base; tot.rec+=r.recebido; tot.fix+=g.fixos; tot.vari+=g.variaveis; tot.res+=res;
    const tag = ms<mesAtual?'realizado':(ms===mesAtual?'mês atual':'previsto');
    linhas+=`<tr style="border-bottom:1px solid var(--line);${ms===mesAtual?'background:rgba(201,168,106,.12)':''}">
      <td style="padding:8px">${PJ_MESES[m]} <span style="font-size:11px;color:var(--muted)">${tag}</span></td>
      <td style="padding:8px;text-align:right">${r.sessoes}</td>
      <td style="padding:8px;text-align:right">${BRL(r.cheia)}</td>
      <td style="padding:8px;text-align:right">${BRL(base)}</td>
      <td style="padding:8px;text-align:right">${BRL(r.recebido)}</td>
      <td style="padding:8px;text-align:right">${BRL(g.fixos)}</td>
      <td style="padding:8px;text-align:right">${BRL(g.variaveis)}</td>
      <td style="padding:8px;text-align:right;color:${cor(res)}">${BRL(res)}</td>
      <td style="padding:8px;text-align:right;color:${cor(acum)}">${BRL(acum)}</td></tr>`;
  }
  const th=t=>`<th style="padding:8px;text-align:right;white-space:nowrap">${t}</th>`;
  html+=`<h3 style="margin:0 0 8px">Ano ${ano}</h3><div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
    <thead><tr style="border-bottom:2px solid var(--line)"><th style="padding:8px;text-align:left">Mês</th>${th('Sessões')}${th('Previsto cheio')}${th('Previsto realista')}${th('Recebido')}${th('Gastos fixos')}${th('Variáveis')}${th('Resultado')}${th('Acumulado')}</tr></thead>
    <tbody>${linhas}<tr style="font-weight:600;border-top:2px solid var(--line)"><td style="padding:8px">Total</td><td></td>
      <td style="padding:8px;text-align:right">${BRL(tot.cheia)}</td><td style="padding:8px;text-align:right">${BRL(tot.real)}</td><td style="padding:8px;text-align:right">${BRL(tot.rec)}</td>
      <td style="padding:8px;text-align:right">${BRL(tot.fix)}</td><td style="padding:8px;text-align:right">${BRL(tot.vari)}</td>
      <td style="padding:8px;text-align:right;color:${cor(tot.res)}">${BRL(tot.res)}</td><td></td></tr></tbody></table></div>
    <p style="font-size:12px;color:var(--muted);margin:8px 0 22px">Meses passados mostram o realizado (sessões não canceladas). Meses futuros usam o maior valor entre o que já está agendado e a frequência do paciente (semanal conta as semanas reais do mês). A previsão realista desconta a taxa de faltas e cancelamentos dos últimos 90 dias. Contas fixas sem lançamento futuro são repetidas pelo último valor; parcelas param no último lançamento.</p>`;
  // detalhe por paciente
  const msDet=window.PJ_MES_DET||proxStr;
  const rDet=pjReceitaMes(msDet,mesAtual,taxa,hoje), gDet=pjGastosMes(msDet,mesAtual);
  const [aD,mD]=msDet.split('-').map(Number);
  let opts=''; for(let i=-2;i<=12;i++){const d=new Date(); d.setDate(1); d.setMonth(d.getMonth()+i); const s=pjMesStr(d); opts+=`<option value="${s}" ${s===msDet?'selected':''}>${PJ_MESES[d.getMonth()]} ${d.getFullYear()}</option>`;}
  html+=`<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px"><h3 style="margin:0">Detalhe do mês</h3>
    <select onchange="window.PJ_MES_DET=this.value;renderProjecaoAnual()" style="border:1px solid var(--line);border-radius:8px;padding:6px 10px">${opts}</select></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:18px">
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="border-bottom:2px solid var(--line)"><th style="padding:8px;text-align:left">Paciente</th><th style="padding:8px;text-align:left">Frequência</th><th style="padding:8px;text-align:left">Dia</th>${th('Valor')}${th('Agendadas')}${th('Sessões')}${th('Previsto')}</tr></thead><tbody>
      ${rDet.porPac.sort((a,b)=>b.v-a.v).map(x=>{const dia=pjDiaSemana(x.p); return `<tr style="border-bottom:1px solid var(--line)${x.ativo?'':';opacity:.55'}">
        <td style="padding:8px">${x.p.codigo?`<span style="color:var(--muted)">${escapeHtml(x.p.codigo)}</span> · `:''}${escapeHtml(nomeCurto? nomeCurto(x.p.nome):x.p.nome)}${x.ativo?'':' <span style="font-size:11px;color:var(--muted)">inativo</span>'}</td>
        <td style="padding:8px">${PJ_FREQ[x.p.frequencia]||'Semanal'}</td><td style="padding:8px">${dia==null?'—':PJ_DIAS[dia]}</td>
        <td style="padding:8px;text-align:right">${BRL(x.p.valor)}</td><td style="padding:8px;text-align:right">${x.nAg}</td>
        <td style="padding:8px;text-align:right">${x.n}</td><td style="padding:8px;text-align:right">${BRL(x.v)}</td></tr>`;}).join('')}
      ${rDet.extras?`<tr><td style="padding:8px" colspan="6">Receitas extras</td><td style="padding:8px;text-align:right">${BRL(rDet.extras)}</td></tr>`:''}
      <tr style="font-weight:600;border-top:2px solid var(--line)"><td style="padding:8px" colspan="5">Total</td><td style="padding:8px;text-align:right">${rDet.sessoes}</td><td style="padding:8px;text-align:right">${BRL(rDet.cheia)}</td></tr>
      </tbody></table></div>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="border-bottom:2px solid var(--line)"><th style="padding:8px;text-align:left">Gasto fixo</th><th style="padding:8px;text-align:left">Origem</th>${th('Valor')}</tr></thead><tbody>
      ${gDet.itens.sort((a,b)=>b.valor-a.valor).map(i=>`<tr style="border-bottom:1px solid var(--line)"><td style="padding:8px">${escapeHtml(i.descricao)}</td><td style="padding:8px;color:var(--muted)">${i.origem}</td><td style="padding:8px;text-align:right">${BRL(i.valor)}</td></tr>`).join('')}
      <tr><td style="padding:8px" colspan="2">Variáveis do mês</td><td style="padding:8px;text-align:right">${BRL(gDet.variaveis)}</td></tr>
      <tr style="font-weight:600;border-top:2px solid var(--line)"><td style="padding:8px" colspan="2">Total</td><td style="padding:8px;text-align:right">${BRL(gDet.total)}</td></tr>
      <tr style="font-weight:600"><td style="padding:8px" colspan="2">Resultado previsto (realista)</td><td style="padding:8px;text-align:right;color:${cor(rDet.realista-gDet.total)}">${BRL(rDet.realista-gDet.total)}</td></tr>
      </tbody></table></div></div>`;
  document.getElementById('anualTable').innerHTML=html;
}
/* ===== fim projeção v2 ===== */
/* ===== Relatórios em PDF: entradas e gastos (nov/2026) ===== */
var RL_MESES=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
function rlIso(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function rlSemanaParaDatas(w){ // "2026-W48" -> [segunda, domingo]
  const [a,s]=w.split('-W').map(Number); const jan4=new Date(a,0,4);
  const seg=new Date(jan4); seg.setDate(jan4.getDate()-((jan4.getDay()+6)%7)+(s-1)*7);
  const dom=new Date(seg); dom.setDate(seg.getDate()+6); return [rlIso(seg),rlIso(dom)];
}
function rlSemanaAtual(){const d=new Date(); const t=new Date(d.getFullYear(),d.getMonth(),d.getDate()+3-((d.getDay()+6)%7)); const j=new Date(t.getFullYear(),0,4); const n=1+Math.round(((t-j)/864e5-3+((j.getDay()+6)%7))/7); return t.getFullYear()+'-W'+String(n).padStart(2,'0');}
function rlPeriodo(pref){
  const tipo=document.getElementById(pref+'Periodo').value;
  const hoje=new Date();
  if(tipo==='semana'){const w=document.getElementById(pref+'Semana').value||rlSemanaAtual(); const [i,f]=rlSemanaParaDatas(w); return {ini:i,fim:f,rotulo:'Semana de '+fmtDateNum(i)+' a '+fmtDateNum(f)};}
  if(tipo==='mes'){const m=document.getElementById(pref+'Mes').value||mesAtualStr(); const [a,mm]=m.split('-').map(Number); return {ini:m+'-01',fim:rlIso(new Date(a,mm,0)),rotulo:RL_MESES[mm-1]+' de '+a};}
  if(tipo==='ano'){const a=document.getElementById(pref+'Ano').value||hoje.getFullYear(); return {ini:a+'-01-01',fim:a+'-12-31',rotulo:'Ano de '+a};}
  const i=document.getElementById(pref+'Ini').value||rlIso(hoje), f=document.getElementById(pref+'Fim').value||i;
  return {ini:i,fim:f,rotulo:fmtDateNum(i)+' a '+fmtDateNum(f)};
}
function rlCamposPeriodo(pref){
  const tipo=document.getElementById(pref+'Periodo').value;
  ['Semana','Mes','Ano','Ini','Fim'].forEach(k=>{const e=document.getElementById(pref+k); if(e) e.style.display='none';});
  const mostrar={semana:['Semana'],mes:['Mes'],ano:['Ano'],personalizado:['Ini','Fim']}[tipo]||[];
  mostrar.forEach(k=>document.getElementById(pref+k).style.display='');
}
function rlEntradasDados(){
  const per=rlPeriodo('rlE'), pac=document.getElementById('rlEPaciente').value, base=document.getElementById('rlEBase').value;
  let cs=state.consultas.filter(c=>c.data>=per.ini && c.data<=per.fim && (!pac || c.pacienteId===pac));
  cs = base==='recebido' ? cs.filter(c=>c.pago) : cs.filter(c=>c.status!=='cancelada' && c.status!=='faltou' && (base!=='realizado' || c.data<=todayStr()));
  cs.sort((a,b)=>(a.data+a.hora).localeCompare(b.data+b.hora));
  const extras = pac ? [] : state.receitasExtra.filter(r=>r.data>=per.ini && r.data<=per.fim);
  const porPac={}; cs.forEach(c=>{const k=c.pacienteId; porPac[k]=porPac[k]||{nome:pacRotulo(paciente(k)),n:0,v:0,pago:0}; porPac[k].n++; porPac[k].v+=consultaValor(c); if(c.pago) porPac[k].pago+=consultaValor(c);});
  const total=cs.reduce((s,c)=>s+consultaValor(c),0)+extras.reduce((s,r)=>s+(Number(r.valor)||0),0);
  return {per,pac,base,cs,extras,porPac:Object.values(porPac).sort((a,b)=>b.v-a.v),total};
}
function rlGastosDados(){
  const per=rlPeriodo('rlG'), tipo=document.getElementById('rlGTipo').value;
  const gs=state.gastos.filter(g=>g.data>=per.ini && g.data<=per.fim && (!tipo || (tipo==='fixa'?g.tipo==='fixa':g.tipo!=='fixa'))).sort((a,b)=>a.data.localeCompare(b.data));
  const porCat={}; gs.forEach(g=>{const k=g.categoria||'Outros'; porCat[k]=(porCat[k]||0)+(Number(g.valor)||0);});
  const fixos=gs.filter(g=>g.tipo==='fixa').reduce((s,g)=>s+(Number(g.valor)||0),0);
  const total=gs.reduce((s,g)=>s+(Number(g.valor)||0),0);
  return {per,tipo,gs,porCat:Object.entries(porCat).sort((a,b)=>b[1]-a[1]),fixos,variaveis:total-fixos,total};
}
var RL_BASE_LBL={recebido:'Recebido (sessões pagas)',realizado:'Realizado (sessões feitas, pagas ou não)',previsto:'Previsto (realizadas + agendadas)'};
function rlTabela(cab,linhas,rodape){
  return `<table><thead><tr>${cab.map(c=>`<th${c.n?' class="n"':''}>${c.t}</th>`).join('')}</tr></thead><tbody>${linhas.join('')}</tbody>${rodape?`<tfoot>${rodape}</tfoot>`:''}</table>`;
}
function rlEntradasHtml(d){
  const resumo = d.pac ? '' : `<h2>Por paciente</h2>`+rlTabela([{t:'Paciente'},{t:'Sessões',n:1},{t:'Total',n:1},{t:'Já pago',n:1}],
    d.porPac.map(p=>`<tr><td>${escapeHtml(p.nome)}</td><td class="n">${p.n}</td><td class="n">${BRL(p.v)}</td><td class="n">${BRL(p.pago)}</td></tr>`)
    .concat(d.extras.length?[`<tr><td>Receitas extras</td><td class="n">${d.extras.length}</td><td class="n">${BRL(d.extras.reduce((s,r)=>s+(Number(r.valor)||0),0))}</td><td class="n">—</td></tr>`]:[]),
    `<tr><td>Total</td><td class="n">${d.cs.length}</td><td class="n">${BRL(d.total)}</td><td class="n"></td></tr>`);
  const detalhe=`<h2>Lançamentos</h2>`+rlTabela([{t:'Data'},{t:'Paciente'},{t:'Tipo'},{t:'Situação'},{t:'Forma'},{t:'Valor',n:1}],
    d.cs.map(c=>`<tr><td>${fmtDateNum(c.data)}</td><td>${escapeHtml(pacRotulo(paciente(c.pacienteId)))}</td><td>${escapeHtml(tipoLabel(tipoEfetivo(c)))}</td><td>${c.pago?'Pago':'A receber'}</td><td>${escapeHtml(c.forma||'—')}</td><td class="n">${BRL(consultaValor(c))}</td></tr>`)
    .concat(d.extras.map(r=>`<tr><td>${fmtDateNum(r.data)}</td><td>${escapeHtml(r.descricao||'Receita extra')}</td><td>Extra</td><td>Recebido</td><td>—</td><td class="n">${BRL(r.valor)}</td></tr>`)),
    `<tr><td colspan="5">Total</td><td class="n">${BRL(d.total)}</td></tr>`);
  return {titulo:'Relatório de entradas', sub:d.per.rotulo+' · '+(d.pac?escapeHtml(pacRotulo(paciente(d.pac))):'Todos os pacientes')+' · '+RL_BASE_LBL[d.base],
    destaques:[['Total',BRL(d.total)],['Sessões',d.cs.length],['Pacientes',d.pac?1:d.porPac.length],['Média por sessão',BRL(d.cs.length?(d.total-d.extras.reduce((s,r)=>s+(Number(r.valor)||0),0))/d.cs.length:0)]],
    corpo:resumo+detalhe, vazio:!d.cs.length&&!d.extras.length};
}
function rlGastosHtml(d){
  const cat=`<h2>Por categoria</h2>`+rlTabela([{t:'Categoria'},{t:'Total',n:1},{t:'%',n:1}],
    d.porCat.map(([c,v])=>`<tr><td>${escapeHtml(c)}</td><td class="n">${BRL(v)}</td><td class="n">${d.total?Math.round(v/d.total*100):0}%</td></tr>`),
    `<tr><td>Total</td><td class="n">${BRL(d.total)}</td><td class="n">100%</td></tr>`);
  const det=`<h2>Lançamentos</h2>`+rlTabela([{t:'Data'},{t:'Descrição'},{t:'Categoria'},{t:'Tipo'},{t:'Valor',n:1}],
    d.gs.map(g=>`<tr><td>${fmtDateNum(g.data)}</td><td>${escapeHtml(g.descricao||'')}</td><td>${escapeHtml(g.categoria||'')}</td><td>${g.tipo==='fixa'?'Fixa':'Variável'}</td><td class="n">${BRL(g.valor)}</td></tr>`),
    `<tr><td colspan="4">Total</td><td class="n">${BRL(d.total)}</td></tr>`);
  return {titulo:'Relatório de gastos', sub:d.per.rotulo+' · '+({'':'Fixos e variáveis',fixa:'Só fixos',variavel:'Só variáveis'}[d.tipo]),
    destaques:[['Total',BRL(d.total)],['Fixos',BRL(d.fixos)],['Variáveis',BRL(d.variaveis)],['Lançamentos',d.gs.length]],
    corpo:cat+det, vazio:!d.gs.length};
}
function rlPdf(r){
  if(r.vazio){ toast('Nada encontrado nesse período.'); return; }
  const win=window.open('','_blank');
  if(!win){ toast('Permita pop-ups para gerar o PDF.'); return; }
  const prof=escapeHtml(state.config.profissional||'Carla Gabrielle Thomas');
  win.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>${r.titulo} · ${r.sub.split(' · ')[0]}</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:wght@500&family=Plus+Jakarta+Sans:wght@400;600&display=swap">
  <style>
    @page{size:A4;margin:16mm 14mm}
    *{box-sizing:border-box} html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body{font-family:'Plus Jakarta Sans',system-ui,sans-serif;color:#3A2F28;font-size:11.5px;line-height:1.5;margin:0}
    header{border-bottom:1px solid #C9A86A;padding-bottom:10px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:flex-end;gap:12px}
    h1{font-family:'Bodoni Moda',Georgia,serif;font-weight:500;font-size:24px;margin:0}
    .sub{color:#6B5144;margin-top:2px} .prof{text-align:right;color:#6B5144;font-size:10.5px}
    .cards{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:18px}
    .card{background:#F5F1EA;border-left:3px solid #6F8570;padding:8px 10px}
    .card b{display:block;font-family:'Bodoni Moda',Georgia,serif;font-size:16px;font-weight:500}
    .card span{font-size:9.5px;letter-spacing:.1em;text-transform:uppercase;color:#8C7C6E}
    h2{font-family:'Bodoni Moda',Georgia,serif;font-weight:500;font-size:15px;margin:18px 0 6px}
    table{width:100%;border-collapse:collapse} th{text-align:left;font-size:9.5px;letter-spacing:.08em;text-transform:uppercase;color:#8C7C6E;border-bottom:1px solid #DED5C6;padding:5px 6px}
    td{padding:5px 6px;border-bottom:1px solid #EBE4D8} .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
    tfoot td{font-weight:600;border-top:1px solid #3A2F28;border-bottom:0} tr{break-inside:avoid}
    footer{margin-top:22px;color:#8C7C6E;font-size:9.5px}
    .no-print{margin:0 0 14px} .no-print button{font:inherit;background:#6F8570;color:#fff;border:0;border-radius:4px;padding:8px 14px;cursor:pointer}
    @media print{.no-print{display:none}}
  </style></head><body>
  <div class="no-print"><button onclick="window.print()">Salvar como PDF / imprimir</button></div>
  <header><div><h1>${r.titulo}</h1><div class="sub">${r.sub}</div></div><div class="prof">${prof}<br>Psicóloga</div></header>
  <div class="cards">${r.destaques.map(([l,v])=>`<div class="card"><span>${l}</span><b>${v}</b></div>`).join('')}</div>
  ${r.corpo}
  <footer>Gerado em ${fmtDateNum(todayStr())} pelo painel do consultório.</footer>
  </body></html>`);
  win.document.close();
  setTimeout(()=>{ try{ win.focus(); win.print(); }catch(e){} }, 600);
}
function rlPreview(tipo){
  const r = tipo==='entradas' ? rlEntradasHtml(rlEntradasDados()) : rlGastosHtml(rlGastosDados());
  const alvo=document.getElementById(tipo==='entradas'?'rlEPrevia':'rlGPrevia');
  alvo.innerHTML = r.vazio ? '<p style="color:var(--muted);font-size:13px">Nada encontrado nesse período.</p>' :
    `<div style="display:flex;gap:16px;flex-wrap:wrap;margin:10px 0">${r.destaques.map(([l,v])=>`<div><div style="font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em">${l}</div><div style="font-size:18px;font-weight:600">${v}</div></div>`).join('')}</div>
     <div class="rl-tab" style="overflow-x:auto;max-height:360px;font-size:13px">${r.corpo}</div>`;
}
function rlFiltrosPeriodo(pref,comSemana){
  const ano=new Date().getFullYear(); let anos=''; for(let a=ano-2;a<=ano+1;a++) anos+=`<option ${a===ano?'selected':''}>${a}</option>`;
  const est='border:1px solid var(--line-strong,var(--line));border-radius:9px;padding:7px 10px;background:var(--surface)';
  return `<select id="${pref}Periodo" onchange="rlCamposPeriodo('${pref}');rlPreview('${pref==='rlE'?'entradas':'gastos'}')" style="${est}">
      ${comSemana?'<option value="semana">Semana</option>':''}<option value="mes" selected>Mês</option><option value="ano">Ano</option><option value="personalizado">Período personalizado</option></select>
    <input type="week" id="${pref}Semana" value="${rlSemanaAtual()}" style="${est};display:none">
    <input type="month" id="${pref}Mes" value="${mesAtualStr()}" style="${est}">
    <select id="${pref}Ano" style="${est};display:none">${anos}</select>
    <input type="date" id="${pref}Ini" style="${est};display:none"><input type="date" id="${pref}Fim" style="${est};display:none">`;
}
function renderRelatoriosPdf(){
  const box=document.getElementById('finPanelRelPdf'); if(!box) return;
  if(!box.dataset.pronto){
    const est='border:1px solid var(--line-strong,var(--line));border-radius:9px;padding:7px 10px;background:var(--surface)';
    const pacs=[...state.pacientes].sort((a,b)=>String(a.codigo||'999').localeCompare(String(b.codigo||'999'),undefined,{numeric:true})).map(p=>`<option value="${p.id}">${escapeHtml(pacRotulo(p))}</option>`).join('');
    box.innerHTML=`
      <div class="card pad" style="margin-bottom:16px">
        <h3 style="margin:0 0 4px">Entradas</h3>
        <p style="margin:0 0 12px;font-size:13px;color:var(--muted)">Por paciente ou total, por semana, mês ou ano.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center" oninput="rlPreview('entradas')" onchange="rlPreview('entradas')">
          ${rlFiltrosPeriodo('rlE',true)}
          <select id="rlEPaciente" style="${est}"><option value="">Todos os pacientes (total)</option>${pacs}</select>
          <select id="rlEBase" style="${est}"><option value="recebido">Recebido (pago)</option><option value="realizado">Realizado</option><option value="previsto">Previsto (com agendadas)</option></select>
          <button class="btn primary sm" onclick="rlPdf(rlEntradasHtml(rlEntradasDados()))">⬇ Exportar PDF</button>
        </div>
        <div id="rlEPrevia"></div>
      </div>
      <div class="card pad">
        <h3 style="margin:0 0 4px">Gastos</h3>
        <p style="margin:0 0 12px;font-size:13px;color:var(--muted)">Agrupados por categoria, com todos os lançamentos.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center" oninput="rlPreview('gastos')" onchange="rlPreview('gastos')">
          ${rlFiltrosPeriodo('rlG',false)}
          <select id="rlGTipo" style="${est}"><option value="">Fixos e variáveis</option><option value="fixa">Só fixos</option><option value="variavel">Só variáveis</option></select>
          <button class="btn primary sm" onclick="rlPdf(rlGastosHtml(rlGastosDados()))">⬇ Exportar PDF</button>
        </div>
        <div id="rlGPrevia"></div>
      </div>
      <style>.rl-tab table{width:100%;border-collapse:collapse}.rl-tab th{text-align:left;font-size:11px;color:var(--muted);border-bottom:1px solid var(--line);padding:6px}.rl-tab td{padding:6px;border-bottom:1px solid var(--line)}.rl-tab .n{text-align:right;white-space:nowrap}.rl-tab tfoot td{font-weight:600}.rl-tab h2{font-size:14px;margin:14px 0 4px}</style>`;
    box.dataset.pronto='1';
  } else {
    const sel=document.getElementById('rlEPaciente'), atual=sel.value;
    sel.innerHTML='<option value="">Todos os pacientes (total)</option>'+[...state.pacientes].sort((a,b)=>String(a.codigo||'999').localeCompare(String(b.codigo||'999'),undefined,{numeric:true})).map(p=>`<option value="${p.id}">${escapeHtml(pacRotulo(p))}</option>`).join('');
    sel.value=atual;
  }
  rlPreview('entradas'); rlPreview('gastos');
}
(function rlInstalar(){
  const btnAnual=document.getElementById('finTabAnualBtn'), panelAnual=document.getElementById('finPanelAnual');
  if(!btnAnual||!panelAnual||document.getElementById('finTabRelPdfBtn')) return;
  btnAnual.textContent='Projeção financeira';
  const b=document.createElement('button'); b.className='btn sm'; b.id='finTabRelPdfBtn'; b.textContent='Relatórios PDF'; b.onclick=()=>finTab('relpdf');
  btnAnual.after(b);
  const p=document.createElement('div'); p.id='finPanelRelPdf'; p.style.display='none'; panelAnual.after(p);
  const original=finTab;
  window.finTab=function(tab){
    if(tab==='relpdf'){ original('__nenhuma__'); p.style.display=''; b.className='btn sm primary'; renderRelatoriosPdf(); return; }
    p.style.display='none'; b.className='btn sm'; original(tab);
  };
})();
/* ===== fim relatórios PDF ===== */
