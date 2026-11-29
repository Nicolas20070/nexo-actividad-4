import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
test('Esquema PostgreSQL y aislamiento de roles en un motor embebido',async t=>{
 const pg=new PGlite();
 try{
 await pg.exec(`create role anon;create role authenticated;
 create schema auth;create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated;
 create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;
 create function storage.foldername(name text) returns text[] language sql immutable as $$select string_to_array(name,'/')$$;`);
 const migration=readdirSync(new URL('../supabase/migrations/',import.meta.url)).find(x=>x.endsWith('initial_contract_management.sql'));
 await pg.exec(readFileSync(new URL('../supabase/migrations/'+migration,import.meta.url),'utf8'));
 const user='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
 const w=(await pg.query("insert into public.workspaces(name) values('Prueba') returning id")).rows[0].id;
 const w2=(await pg.query("insert into public.workspaces(name) values('Otra organización') returning id")).rows[0].id;
 await pg.query('insert into auth.users values($1),($2)',[user,other]);
 await pg.query("insert into public.profiles values($1,$2,'Gestor','gestor'),($3,$4,'Consulta','consulta')",[user,w,other,w2]);
 await pg.query("insert into public.suppliers(workspace_id,nit,name,service,status) values($1,'900.100-1','Prueba','Servicio','Activo'),($2,'900.100-2','Segunda','Servicio','Activo')",[w,w2]);
 await t.test('La migración crea 12 tablas de dominio con RLS',async()=>{
  const r=await pg.query("select count(*)::int n from pg_tables where schemaname='public' and rowsecurity");assert.equal(r.rows[0].n,12);
 });
 await t.test('La función de evaluación valida pesos y devuelve 82',async()=>{
  const r=await pg.query("select private.eval_score('[30,25,20,15,10]'::jsonb,'[4,5,4,3,4]'::jsonb)::float as score");assert.equal(r.rows[0].score,82);
  await assert.rejects(()=>pg.query("select private.eval_score('[30,25,20,15,5]'::jsonb,'[4,5,4,3,4]'::jsonb)"));
 });
 await t.test('RLS solo expone proveedores de la organización del usuario',async()=>{
  await pg.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${user}',false);`);
  const r=await pg.query('select name from public.suppliers');assert.equal(r.rows.length,1);assert.equal(r.rows[0].name,'Prueba');await pg.exec('reset role;');
 });
 await t.test('Consulta no puede insertar proveedores por SQL ni cambiar su rol',async()=>{
  await pg.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${other}',false);`);
  await assert.rejects(()=>pg.query("insert into public.suppliers(workspace_id,nit,name,service,status) values($1,'x','x','x','Activo')",[w2]));
  await assert.rejects(()=>pg.query("update public.profiles set role='admin' where id=$1",[other]));await pg.exec('reset role;');
 });
 }finally{await pg.close();}
});
