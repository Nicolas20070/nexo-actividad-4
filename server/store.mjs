import {DatabaseSync} from 'node:sqlite';
import {randomUUID,randomBytes,scryptSync} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {today,datePlus,normalizeNit,scoreEvaluation} from './domain.mjs';

export const DATA=path.resolve(process.env.DATA_DIR||'data');mkdirSync(DATA,{recursive:true});mkdirSync(path.join(DATA,'files'),{recursive:true});
export const db=new DatabaseSync(path.join(DATA,'nexo.sqlite'));
db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
db.exec(`
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('admin','gestor','consulta')),password_hash TEXT NOT NULL,salt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),csrf TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS suppliers(id TEXT PRIMARY KEY,nit TEXT NOT NULL,nit_key TEXT UNIQUE NOT NULL,name TEXT NOT NULL,service TEXT NOT NULL,contact TEXT,email TEXT,phone TEXT,status TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS contracts(id TEXT PRIMARY KEY,code TEXT UNIQUE NOT NULL,supplier_id TEXT NOT NULL REFERENCES suppliers(id),title TEXT NOT NULL,area TEXT NOT NULL,owner TEXT NOT NULL,value REAL NOT NULL CHECK(value>=0),start_date TEXT NOT NULL,end_date TEXT NOT NULL CHECK(end_date>=start_date),status TEXT NOT NULL,notes TEXT,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,supplier_id TEXT NOT NULL REFERENCES suppliers(id),contract_id TEXT REFERENCES contracts(id),name TEXT NOT NULL,type TEXT NOT NULL,rule TEXT NOT NULL,issued_date TEXT,due_date TEXT,review_date TEXT,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS revisions(id TEXT PRIMARY KEY,document_id TEXT NOT NULL REFERENCES documents(id),version INTEGER NOT NULL,filename TEXT NOT NULL,original_name TEXT NOT NULL,size INTEGER NOT NULL,created_by TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(document_id,version));
CREATE TABLE IF NOT EXISTS obligations(id TEXT PRIMARY KEY,contract_id TEXT NOT NULL REFERENCES contracts(id),title TEXT NOT NULL,responsible TEXT NOT NULL,due_date TEXT NOT NULL,status TEXT NOT NULL,evidence TEXT,closed_date TEXT,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS evaluations(id TEXT PRIMARY KEY,supplier_id TEXT NOT NULL REFERENCES suppliers(id),contract_id TEXT REFERENCES contracts(id),period TEXT NOT NULL,date TEXT NOT NULL,weights TEXT NOT NULL,notes TEXT NOT NULL,score REAL NOT NULL,comments TEXT,created_by TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS commitments(id TEXT PRIMARY KEY,supplier_id TEXT NOT NULL REFERENCES suppliers(id),contract_id TEXT REFERENCES contracts(id),evaluation_id TEXT REFERENCES evaluations(id),title TEXT NOT NULL,responsible TEXT NOT NULL,due_date TEXT NOT NULL,status TEXT NOT NULL,evidence TEXT,closed_date TEXT,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS modifications(id TEXT PRIMARY KEY,contract_id TEXT NOT NULL REFERENCES contracts(id),previous_date TEXT NOT NULL,new_date TEXT NOT NULL,reason TEXT NOT NULL,evidence TEXT NOT NULL,created_by TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,entity TEXT NOT NULL,entity_id TEXT NOT NULL,action TEXT NOT NULL,actor TEXT NOT NULL,before_data TEXT,after_data TEXT,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS contracts_supplier_idx ON contracts(supplier_id);
CREATE INDEX IF NOT EXISTS contracts_end_idx ON contracts(end_date);
CREATE INDEX IF NOT EXISTS documents_supplier_idx ON documents(supplier_id);
CREATE INDEX IF NOT EXISTS documents_contract_idx ON documents(contract_id);
CREATE INDEX IF NOT EXISTS evaluations_supplier_idx ON evaluations(supplier_id,date);
CREATE INDEX IF NOT EXISTS obligations_contract_idx ON obligations(contract_id,due_date);
CREATE INDEX IF NOT EXISTS commitments_supplier_idx ON commitments(supplier_id,due_date);
CREATE INDEX IF NOT EXISTS audit_created_idx ON audit(created_at);
`);
export const tables=['suppliers','contracts','documents','revisions','obligations','evaluations','commitments','modifications','audit'];
const structured=new Set(['weights','notes','before_data','after_data']);
function decode(row){if(!row)return null; const r={...row};for(const k of structured)if((k!=='notes'||'score' in r)&&typeof r[k]==='string'&&['[','{'].includes(r[k][0]))try{r[k]=JSON.parse(r[k]);}catch{}return r;}
export const all=t=>{if(!tables.includes(t))throw Error('Tabla no autorizada');return db.prepare('SELECT * FROM '+t).all().map(decode);};
export const get=(t,id)=>{if(!tables.includes(t))throw Error('Tabla no autorizada');return decode(db.prepare('SELECT * FROM '+t+' WHERE id=?').get(id));};
export function insert(t,obj){
 if(!tables.includes(t))throw Error('Tabla no autorizada'); const cols=Object.keys(obj);const allowed=db.prepare('PRAGMA table_info('+t+')').all().map(c=>c.name);if(cols.some(c=>!allowed.includes(c)))throw Error('Campo no autorizado');
 db.prepare(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(()=>'?').join(',')})`).run(...cols.map(k=>obj[k]===undefined?null:(typeof obj[k]==='object'&&obj[k]!==null?JSON.stringify(obj[k]):obj[k])));
 return get(t,obj.id);
}
export function update(t,id,fields){
 const cols=Object.keys(fields);const allowed=db.prepare('PRAGMA table_info('+t+')').all().map(c=>c.name);
 if(!tables.includes(t)||cols.some(c=>!allowed.includes(c)||c==='id'))throw Error('Campo no autorizado');
 db.prepare(`UPDATE ${t} SET ${cols.map(c=>c+'=?').join(',')} WHERE id=?`).run(...cols.map(k=>typeof fields[k]==='object'&&fields[k]!==null?JSON.stringify(fields[k]):fields[k]),id);return get(t,id);
}
export const snapshot=()=>Object.fromEntries(tables.map(t=>[t,all(t)]));
export function audit(t,id,action,actor,before,after){insert('audit',{id:randomUUID(),entity:t,entity_id:id,action,actor,before_data:before||null,after_data:after||null,created_at:new Date().toISOString()});}
export const stamp=()=>({id:randomUUID(),created_at:new Date().toISOString()});
export function simplePDF(text){
 const s=text.replace(/[^\x20-\x7E]/g,' ').replace(/[()\\]/g,' ');
 const contents=`BT /F1 16 Tf 50 750 Td (${s}) Tj 0 -28 Td /F1 11 Tf (Documento ficticio para el prototipo academico Nexo.) Tj ET`;
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${contents.length} >>\nstream\n${contents}\nendstream`];
 let out='%PDF-1.4\n',offsets=[0];objs.forEach((o,i)=>{offsets.push(Buffer.byteLength(out));out+=`${i+1} 0 obj\n${o}\nendobj\n`;});const start=Buffer.byteLength(out);out+=`xref\n0 6\n0000000000 65535 f \n`+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;return Buffer.from(out);
}
function seed(){
 if(db.prepare('SELECT count(*) n FROM users').get().n===0){
   for(const [role,name]of [['admin','Administrador Demo'],['gestor','Laura Gestora'],['consulta','Dirección Consulta']]){
     const salt=randomBytes(16).toString('hex');db.prepare('INSERT INTO users VALUES (?,?,?,?,?,?)').run(randomUUID(),role+'@nexo.demo',name,role,scryptSync('NexoDemo2026!',salt,64).toString('hex'),salt);
   }
 }
 if(all('suppliers').length)return;
 const names=['Andina Mantenimiento','Servicios Horizonte','Tecnología Delta','Soluciones El Roble','Ingeniería Nova','Aseo Integral Prisma','Redes y Soporte Vector','Equipos Orión','Consultoría Norte','Seguridad Áurea'];
 const services=['Mantenimiento preventivo','Soporte tecnológico','Redes y conectividad','Adecuaciones locativas','Inspección de equipos','Aseo empresarial','Mesa de ayuda','Alquiler de equipos','Consultoría administrativa','Control de acceso'];
 names.forEach((name,i)=>{
   const s=insert('suppliers',{...stamp(),nit:`900.${String(110100+i)}-${i}`,nit_key:normalizeNit(`900.${110100+i}-${i}`),name:name+' S.A.S.',service:services[i],contact:['Laura Gómez','Andrés Ruiz','María Torres'][i%3],email:`contacto${i+1}@proveedor.example`,phone:`601555${String(1000+i)}`,status:'Activo',created_at:datePlus(-120)+'T15:00:00Z'});
   for(let j=0;j<2;j++){
     const end=[18,45,-7,120,5,85,30,61,0,180][(i+j)%10];
     const c=insert('contracts',{...stamp(),code:`CT-2026-${String(i*2+j+1).padStart(3,'0')}`,supplier_id:s.id,title:services[i]+(j?' - sede norte':' - sede principal'),area:['Operaciones','Administración','Tecnología'][i%3],owner:['Laura Gómez','Andrés Ruiz','María Torres'][i%3],value:5400000+(i*2+j)*1750000,start_date:datePlus(-180),end_date:datePlus(end),status:i===1&&j===0?'En renovación':'Vigente',notes:'Contrato ficticio para demostración académica.'});
     insert('obligations',{...stamp(),contract_id:c.id,title:j?'Entregar informe de seguimiento':'Realizar visita de mantenimiento',responsible:c.owner,due_date:datePlus((i%5)*8-5),status:i%3===0?'Cumplido':'Pendiente',evidence:i%3===0?'Acta de visita ficticia A-001':null,closed_date:i%3===0?today():null});
   }
   const contracts=all('contracts').filter(c=>c.supplier_id===s.id);
   for(let k=0;k<3;k++){
     const d=insert('documents',{...stamp(),supplier_id:s.id,contract_id:k===0?null:contracts[0].id,name:['RUT','Póliza de cumplimiento','Certificado de Cámara de Comercio'][k]+' · '+name,type:['RUT','Póliza','Cámara de Comercio'][k],rule:['sin_vencimiento','explicito','revision'][k],issued_date:datePlus(-40),due_date:k===1?datePlus(i*8-10):null,review_date:k===2?datePlus(i*10-15):null});
     const data=simplePDF(d.name);const key=randomUUID()+'.pdf';writeFileSync(path.join(DATA,'files',key),data);
     insert('revisions',{...stamp(),document_id:d.id,version:1,filename:key,original_name:['rut','poliza','camara'][k]+'.pdf',size:data.length,created_by:'Configuración inicial'});
   }
   for(let k=0;k<3;k++){
     const weights=[30,25,20,15,10],notes=k===2?[4,5,4,3,4]:[4,4,k===0?5:3,4,4];
     const e=insert('evaluations',{...stamp(),supplier_id:s.id,contract_id:contracts[0].id,period:['Periodo anterior','Seguimiento intermedio','Evaluación reciente'][k],date:datePlus(-180+k*60+i*3),weights,notes,score:scoreEvaluation(weights,notes),comments:k===2?'Mejorar la oportunidad en respuestas.':'Seguimiento académico de demostración.',created_by:'Laura Gestora'});
     if(k===2)insert('commitments',{...stamp(),supplier_id:s.id,contract_id:contracts[0].id,evaluation_id:e.id,title:'Mejorar tiempo de respuesta a solicitudes',responsible:s.contact,due_date:datePlus(i*4-8),status:i===4?'Cumplido':i%2?'En proceso':'Pendiente',evidence:i===4?'Informe de respuesta validado':null,closed_date:i===4?today():null});
   }
 });
 audit('system','seed','Configuración de demostración','Sistema',null,{suppliers:10,contracts:20,documents:30});
}
seed();
