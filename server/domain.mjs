import { EvaluacionPonderada } from './modelo/evaluacion-ponderada.mjs';
import { Vencimiento } from './modelo/vencimiento.mjs';

export const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const datePlus = (days, base=today()) => new Date(Date.parse(base+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);
export function daysLeft(date, base = today()) {
  return new Vencimiento(date, base).dias;
}

export function validity(date, base = today(), threshold = 60) {
  return new Vencimiento(date, base).clasificar(threshold);
}

export function scoreEvaluation(weights, notes) {
  return new EvaluacionPonderada(weights, notes).puntaje;
}

export const normalizeNit = nit => String(nit).replace(/[.\s-]/g,'').toUpperCase();
export function buildAlerts(data,base=today()){
  const alerts=[];
  const add=(id,type,title,detail,date,contract_id=null,supplier_id=null,threshold=30)=>{
    const d=daysLeft(date,base); if(d===null||d>threshold)return;
    alerts.push({id,type,title,detail,date,days:d,priority:d<=30?'Alta':'Media',contract_id,supplier_id});
  };
  for(const c of data.contracts){
    if(!['Finalizado','Cancelado','Borrador'].includes(c.status)) add('contract-'+c.id,'Contrato',c.code,c.title,c.end_date,c.id,c.supplier_id,60);
  }
  for(const d of data.documents){
    const date=d.rule==='revision'?d.review_date:d.rule==='sin_vencimiento'?null:d.due_date;
    if(date) add('document-'+d.id,d.rule==='revision'?'Revisión documental':'Documento',d.name,d.rule==='revision'?'Revisión interna pendiente':d.type,date,d.contract_id,d.supplier_id);
  }
  for(const o of data.obligations) if(o.status!=='Cumplido') add('obligation-'+o.id,'Obligación',o.title,o.responsible,o.due_date,o.contract_id,null,7);
  for(const c of data.commitments) if(c.status!=='Cumplido') add('commitment-'+c.id,'Compromiso',c.title,c.responsible,c.due_date,c.contract_id,c.supplier_id,7);
  for(const s of data.suppliers){
    if(s.status!=='Activo')continue;
    const ev=data.evaluations.filter(e=>e.supplier_id===s.id).sort((a,b)=>b.date.localeCompare(a.date))[0];
    const next=datePlus(90,ev?.date||s.created_at.slice(0,10));
    add('evaluation-'+s.id,'Evaluación',s.name,'Evaluación trimestral',next,null,s.id,7);
  }
  return alerts.sort((a,b)=>a.days-b.days||a.title.localeCompare(b.title));
}
export function csv(rows){
  const safe=v=>{let s=String(v??'');if(/^[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
  return '\uFEFF'+rows.map(r=>r.map(safe).join(';')).join('\r\n');
}
