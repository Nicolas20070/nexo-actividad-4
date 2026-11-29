import express from 'express';
import multer from 'multer';
import {randomBytes,randomUUID,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import path from 'node:path';
import {z} from 'zod';
import {db,DATA,all,get,insert,update,snapshot,audit,stamp,tables} from './store.mjs';
import {today,normalizeNit,scoreEvaluation,buildAlerts,csv} from './domain.mjs';
import {mountSwagger} from './swagger.mjs';

const app=express(),port=Number(process.env.PORT||4173),host=process.env.HOST||'127.0.0.1';
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:1}});
app.disable('x-powered-by');
app.use((req,res,next)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','DENY');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
 if(req.path.startsWith('/api/'))res.setHeader('Cache-Control','no-store');
 const origin=req.headers.origin;
 let sameOrigin=false;try{sameOrigin=Boolean(origin)&&new URL(origin).host===req.headers.host;}catch{}
 if(!['GET','HEAD','OPTIONS'].includes(req.method)&&origin&&!sameOrigin&&!['http://localhost:5173','http://127.0.0.1:5173',`http://localhost:${port}`,`http://127.0.0.1:${port}`,process.env.APP_ORIGIN].includes(origin))return res.status(403).json({error:'Origen no permitido.'});
 next();
});
mountSwagger(app);
app.use(express.json({limit:'20mb'}));
const tokenHash=t=>createHash('sha256').update(t).digest('hex');
const cookies=req=>Object.fromEntries((req.headers.cookie||'').split(';').filter(Boolean).map(c=>{const i=c.indexOf('=');return [c.slice(0,i).trim(),c.slice(i+1)];}));
const fail=(msg,status=400)=>Object.assign(new Error(msg),{status});
const publicUser=u=>({id:u.id,email:u.email,name:u.name,role:u.role});
const attempts=new Map();
app.get('/api/health',(_,res)=>res.json({ok:true,version:'0.2.0',mode:'local',date:today()}));
app.post('/api/login',(req,res,next)=>{try{
 const key=req.ip,now=Date.now();let att=attempts.get(key)||{count:0,start:now};if(now-att.start>900000)att={count:0,start:now};attempts.set(key,att);
 if(att.count>=15)throw fail('Demasiados intentos. Espera 15 minutos.',429);
 const {email,password}=z.object({email:z.string().email(),password:z.string().min(1).max(150)}).parse(req.body);
 const u=db.prepare('SELECT * FROM users WHERE email=?').get(email.toLowerCase());
 const candidate=scryptSync(password,u?.salt||'invalid-salt',64);
 if(!u||!timingSafeEqual(candidate,Buffer.from(u.password_hash,'hex'))){att.count++;throw fail('Correo o contraseña incorrectos.',401);}
 attempts.delete(key); const token=randomBytes(32).toString('hex'),csrf=randomBytes(24).toString('hex');
 db.prepare('DELETE FROM sessions WHERE expires<?').run(now);db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(tokenHash(token),u.id,csrf,now+8*3600000);
 res.cookie('nexo_session',token,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',maxAge:8*3600000,path:'/'});res.json({user:publicUser(u),csrf});
 }catch(e){next(e);}});
app.use('/api',(req,res,next)=>{
 const token=cookies(req).nexo_session;
 const s=token&&db.prepare('SELECT sessions.*,users.email,users.name,users.role FROM sessions JOIN users ON users.id=sessions.user_id WHERE token=? AND expires>?').get(tokenHash(token),Date.now());
 if(!s)return res.status(401).json({error:'Inicia sesión para continuar.'});req.user={id:s.user_id,email:s.email,name:s.name,role:s.role};req.session=s;
 if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers['x-csrf-token']!==s.csrf)return res.status(403).json({error:'Sesión de formulario no válida. Recarga la página.'});next();
});
const writer=(req,res,next)=>req.user.role==='consulta'?res.status(403).json({error:'Tu rol permite consultar; esta operación requiere gestor o administrador.'}):next();
const admin=(req,res,next)=>req.user.role!=='admin'?res.status(403).json({error:'Esta operación requiere administrador.'}):next();
app.get('/api/me',(req,res)=>res.json({user:req.user,csrf:req.session.csrf}));
app.post('/api/logout',(req,res)=>{db.prepare('DELETE FROM sessions WHERE token=?').run(req.session.token);res.clearCookie('nexo_session',{path:'/'});res.json({ok:true});});
const baseData=()=>{const s=snapshot();return {...s,alerts:buildAlerts(s),date:today(),settings:{weights:JSON.parse(db.prepare("SELECT value FROM settings WHERE key='weights'").get()?.value||'[30,25,20,15,10]')}};};
app.get('/api/data',(req,res)=>res.json({...baseData(),users:db.prepare('SELECT id,name,email,role FROM users').all(),mode:'local',last_review:db.prepare("SELECT value FROM settings WHERE key='last_review'").get()?.value||null}));
const str=z.string().trim().min(1).max(500),optional=z.string().trim().max(3000).nullable().optional().default(null);
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/,'Usa una fecha válida.').refine(d=>!isNaN(Date.parse(d+'T12:00:00Z'))&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d,'Fecha inexistente.');
const optdate=date.nullable().optional().default(null),id=z.string().uuid();
const schemas={
 suppliers:z.object({nit:str.max(50),name:str,service:str,contact:optional,email:z.union([z.string().email(),z.literal('')]).optional().default(''),phone:optional,status:z.enum(['Activo','Inactivo','En revisión','Bloqueado'])}),
 contracts:z.object({code:str.max(60),supplier_id:id,title:str,area:str,owner:str,value:z.coerce.number().finite().min(0).max(1e14),start_date:date,end_date:date,status:z.enum(['Borrador','Vigente','En renovación','Finalizado','Cancelado']),notes:optional}),
 documents:z.object({supplier_id:id,contract_id:id.nullable().optional().default(null),name:str,type:z.enum(['RUT','Póliza','Cámara de Comercio','Certificación bancaria','Otro']),rule:z.enum(['sin_vencimiento','explicito','revision','contrato']),issued_date:optdate,due_date:optdate,review_date:optdate}),
 obligations:z.object({contract_id:id,title:str,responsible:str,due_date:date,status:z.enum(['Pendiente','En proceso','Cumplido']),evidence:optional}),
 evaluations:z.object({supplier_id:id,contract_id:id.nullable().optional().default(null),period:str,date,weights:z.array(z.number()).length(5),notes:z.array(z.number()).length(5),comments:optional}),
 commitments:z.object({supplier_id:id,contract_id:id.nullable().optional().default(null),evaluation_id:id.nullable().optional().default(null),title:str,responsible:str,due_date:date,status:z.enum(['Pendiente','En proceso','Cumplido']),evidence:optional})
};
function validated(table,input,before=null){
 const v=schemas[table].parse(input);
 if(table==='suppliers')v.nit_key=normalizeNit(v.nit);
 if(table==='contracts'){
   if(v.end_date<v.start_date)throw fail('La fecha final no puede ser anterior al inicio.');
   if(before&&v.end_date!==before.end_date)throw fail('Usa Registrar modificación para cambiar la fecha final y conservar la evidencia.');
 }
 if(v.supplier_id&&!get('suppliers',v.supplier_id))throw fail('El proveedor no existe.');
 if(v.contract_id){const c=get('contracts',v.contract_id);if(!c)throw fail('El contrato no existe.');if(v.supplier_id&&c.supplier_id!==v.supplier_id)throw fail('El contrato pertenece a otro proveedor.');}
 if(v.evaluation_id){const e=get('evaluations',v.evaluation_id);if(!e||e.supplier_id!==v.supplier_id)throw fail('La evaluación no corresponde al proveedor.');}
 if(['obligations','commitments'].includes(table)){
   if(v.status==='Cumplido'&&!v.evidence?.trim())throw fail('Registra evidencia antes de marcar el cumplimiento.');v.closed_date=v.status==='Cumplido'?(before?.closed_date||today()):null;
 }
 if(table==='documents'){
   if(v.type==='RUT'&&v.rule!=='sin_vencimiento')throw fail('El RUT se registra sin vencimiento; su revisión interna no es caducidad.');
   if(['explicito','contrato'].includes(v.rule)&&!v.due_date)throw fail('Indica la fecha de vencimiento o cobertura.');
   if(v.rule==='revision'&&!v.review_date)throw fail('Indica la fecha de revisión interna.');
   if(v.rule==='contrato'&&!v.contract_id)throw fail('La cobertura requiere un contrato asociado.');
   if(v.rule==='sin_vencimiento'){v.due_date=null;v.review_date=null;}
   if(v.rule==='revision')v.due_date=null;
   if(v.issued_date&&v.due_date&&v.due_date<v.issued_date)throw fail('El vencimiento no puede ser anterior a la expedición.');
 }
 if(table==='evaluations')v.score=scoreEvaluation(v.weights,v.notes);
 return v;
}
app.post('/api/records/:table',writer,(req,res,next)=>{try{
 const t=req.params.table;if(!schemas[t]||t==='documents')throw fail('Operación no disponible.',404);
 const data=validated(t,req.body);if(t==='evaluations')data.created_by=req.user.name;
 const row=insert(t,{...stamp(),...data});audit(t,row.id,'Creación',req.user.name,null,row);res.status(201).json(row);
 }catch(e){next(e);}});
app.put('/api/records/:table/:id',writer,(req,res,next)=>{try{
 const t=req.params.table;if(!schemas[t]||['evaluations','documents'].includes(t))throw fail('Este registro conserva su historial y no admite edición directa.',404);
 const before=get(t,id.parse(req.params.id));if(!before)throw fail('Registro no encontrado.',404);
 const row=update(t,before.id,validated(t,req.body,before));audit(t,row.id,'Actualización',req.user.name,before,row);res.json(row);
 }catch(e){next(e);}});
app.post('/api/contracts/:id/modifications',writer,(req,res,next)=>{try{
 const c=get('contracts',id.parse(req.params.id));if(!c)throw fail('Contrato no encontrado.',404);
 const v=z.object({new_date:date,reason:str,evidence:str}).parse(req.body);if(v.new_date<c.start_date)throw fail('La fecha final es anterior al inicio.');if(v.new_date===c.end_date)throw fail('La nueva fecha debe ser diferente.');
 db.exec('BEGIN');try{const m=insert('modifications',{...stamp(),contract_id:c.id,previous_date:c.end_date,...v,created_by:req.user.name});const after=update('contracts',c.id,{end_date:v.new_date});audit('contracts',c.id,'Modificación contractual',req.user.name,c,after);db.exec('COMMIT');res.status(201).json(m);}catch(e){db.exec('ROLLBACK');throw e;}
 }catch(e){next(e);}});
function saveRevision(document,file,actor){
 if(!file||file.mimetype!=='application/pdf'||file.buffer.subarray(0,5).toString()!=='%PDF-')throw fail('Adjunta un archivo PDF válido, de máximo 10 MB.');
 const filename=randomUUID()+'.pdf',versions=all('revisions').filter(r=>r.document_id===document.id);
 writeFileSync(path.join(DATA,'files',filename),file.buffer);
 return insert('revisions',{...stamp(),document_id:document.id,version:versions.reduce((n,v)=>Math.max(n,v.version),0)+1,filename,original_name:file.originalname.replace(/[\x00-\x1f]/g,'').slice(0,200),size:file.size,created_by:actor});
}
app.post('/api/documents/upload',writer,upload.single('file'),(req,res,next)=>{try{
 const v=validated('documents',JSON.parse(req.body.metadata||'{}'));if(!req.file)throw fail('Selecciona un PDF.');
 if(req.file.mimetype!=='application/pdf'||req.file.buffer.subarray(0,5).toString()!=='%PDF-')throw fail('El archivo debe ser un PDF válido.');
 db.exec('BEGIN');try{const d=insert('documents',{...stamp(),...v});const revision=saveRevision(d,req.file,req.user.name);audit('documents',d.id,'Carga de documento',req.user.name,null,{...d,revision:revision.id});db.exec('COMMIT');res.status(201).json(d);}catch(e){db.exec('ROLLBACK');throw e;}
 }catch(e){next(e);}});
app.post('/api/documents/:id/revisions',writer,upload.single('file'),(req,res,next)=>{try{
 const d=get('documents',id.parse(req.params.id));if(!d)throw fail('Documento no encontrado.',404);const revision=saveRevision(d,req.file,req.user.name);audit('documents',d.id,'Nueva revisión',req.user.name,null,revision);res.status(201).json(revision);
 }catch(e){next(e);}});
app.get('/api/revisions/:id/download',(req,res,next)=>{try{
 const r=get('revisions',id.parse(req.params.id));if(!r)throw fail('Archivo no encontrado.',404);
 const file=path.join(DATA,'files',r.filename);if(!existsSync(file))throw fail('Archivo no disponible.',404);
 res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(r.original_name)}`);res.send(readFileSync(file));
 }catch(e){next(e);}});
const recalc=()=>db.prepare("INSERT INTO settings(key,value) VALUES('last_review',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(new Date().toISOString());
recalc();const interval=setInterval(()=>{if(!db.prepare("SELECT value FROM settings WHERE key='last_review'").get()?.value.startsWith(today()))recalc();},60000);interval.unref();
app.post('/api/actions/recalculate',writer,(req,res)=>{recalc();res.json({alerts:buildAlerts(snapshot())});});
app.put('/api/config/weights',admin,(req,res,next)=>{try{
 const weights=z.array(z.number()).length(5).parse(req.body.weights);scoreEvaluation(weights,[1,1,1,1,1]);const before=JSON.parse(db.prepare("SELECT value FROM settings WHERE key='weights'").get()?.value||'[30,25,20,15,10]');
 db.prepare("INSERT INTO settings(key,value) VALUES('weights',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(weights));audit('settings','weights','Plantilla de evaluación',req.user.name,before,weights);res.json({weights});
 }catch(e){next(e);}});
app.get('/api/export/contracts',(req,res)=>{const d=baseData();res.setHeader('Content-Type','text/csv; charset=utf-8');res.attachment('contratos.csv');res.send(csv([['Código','Proveedor','Objeto','Área','Responsable','Valor COP','Inicio','Fin','Trámite'],...d.contracts.map(c=>[c.code,d.suppliers.find(s=>s.id===c.supplier_id)?.name,c.title,c.area,c.owner,c.value,c.start_date,c.end_date,c.status])]));});
app.get('/api/backup',admin,(req,res)=>{const data=snapshot(),files=Object.fromEntries(data.revisions.map(r=>[r.filename,readFileSync(path.join(DATA,'files',r.filename)).toString('base64')]));res.attachment('nexo-respaldo-'+today()+'.json');res.json({format:'nexo-backup-v1',date:new Date().toISOString(),data,files,weights:baseData().settings.weights});});
app.post('/api/actions/restore',admin,(req,res,next)=>{try{
 const b=req.body;if(b.format!=='nexo-backup-v1'||!b.data||!b.files)throw fail('El respaldo no tiene el formato esperado.');
 for(const t of tables){if(!Array.isArray(b.data[t])||b.data[t].length>50000)throw fail('El respaldo no contiene todas las tablas.');for(const row of b.data[t]){id.parse(row.id);if(schemas[t]){const cleaned=schemas[t].parse(row);if(t==='evaluations'&&scoreEvaluation(cleaned.weights,cleaned.notes)!==row.score)throw fail('La evaluación del respaldo es inconsistente.');if(t==='contracts'&&cleaned.end_date<cleaned.start_date)throw fail('Fechas contractuales inconsistentes en el respaldo.');if(t==='suppliers'&&normalizeNit(cleaned.nit)!==row.nit_key)throw fail('NIT inconsistente en el respaldo.');} }}
 for(const r of b.data.revisions){if(!/^[a-f0-9-]{36}\.pdf$/.test(r.filename)||typeof b.files[r.filename]!=='string')throw fail('El respaldo tiene referencias de archivo inválidas.');const buffer=Buffer.from(b.files[r.filename],'base64');if(buffer.length>10485760||buffer.subarray(0,5).toString()!=='%PDF-')throw fail('PDF de respaldo no válido.');}
 db.exec('BEGIN');try{
   for(const t of [...tables].reverse())db.prepare('DELETE FROM '+t).run();
   for(const t of tables)for(const row of b.data[t])insert(t,row);
   if(b.weights){scoreEvaluation(b.weights,[1,1,1,1,1]);db.prepare("INSERT INTO settings(key,value) VALUES('weights',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(b.weights));}
   for(const r of b.data.revisions)writeFileSync(path.join(DATA,'files',r.filename),Buffer.from(b.files[r.filename],'base64'));
   audit('system','restore','Restauración de respaldo',req.user.name,null,{tables:tables.length});db.exec('COMMIT');res.json({ok:true});
 }catch(e){db.exec('ROLLBACK');throw e;}
 }catch(e){next(e);}});
app.use('/api',(_,res)=>res.status(404).json({error:'Ruta no encontrada.'}));
const dist=path.resolve('dist');if(existsSync(dist)){app.use(express.static(dist));app.get('/{*path}',(_,res)=>res.sendFile('index.html',{root:dist}));}
app.use((err,req,res,next)=>{
 if(err instanceof z.ZodError)return res.status(400).json({error:err.issues.map(i=>`${i.path.join('.')}: ${i.message}`).join(' · ')});
 if(err.code==='LIMIT_FILE_SIZE')return res.status(400).json({error:'El archivo supera 10 MB.'});
 if(/UNIQUE constraint/.test(err.message))return res.status(409).json({error:'Ya existe un registro con ese NIT o código.'});
 if(/FOREIGN KEY/.test(err.message))return res.status(400).json({error:'La relación indicada no existe o está en uso.'});
 if(!err.status)console.error('API:',err.message);res.status(err.status||400).json({error:err.status?err.message:'No fue posible completar la operación. Revisa los datos.'});
});
app.listen(port,host,()=>console.log(`Nexo disponible en http://${host}:${port}`));
