-- Esquema PostgreSQL propuesto. Pendiente de aplicación y validación en un proyecto Supabase.
-- No contiene cuentas, claves ni documentos reales.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.workspaces (
 id uuid primary key default gen_random_uuid(), name text not null,
 created_at timestamptz not null default now()
);
create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id),
 name text not null, role text not null check(role in ('admin','gestor','consulta'))
);
alter table public.profiles enable row level security;
create policy profile_self_read on public.profiles for select to authenticated using(id=(select auth.uid()));
revoke all on public.profiles from anon,authenticated;
grant select on public.profiles to authenticated;

create function private.workspace_id() returns uuid language sql stable security invoker set search_path='' as $$
 select workspace_id from public.profiles where id=(select auth.uid())
$$;
create function private.app_role() returns text language sql stable security invoker set search_path='' as $$
 select role from public.profiles where id=(select auth.uid())
$$;
revoke all on function private.workspace_id() from public,anon;
revoke all on function private.app_role() from public,anon;
grant execute on function private.workspace_id(),private.app_role() to authenticated;
alter table public.workspaces enable row level security;
create policy workspace_member_read on public.workspaces for select to authenticated using(id=(select private.workspace_id()));
grant select on public.workspaces to authenticated;

create function private.eval_score(weights jsonb,notes jsonb) returns numeric language plpgsql immutable security invoker set search_path='' as $$
declare total numeric:=0; result numeric:=0; w numeric; n numeric;
begin
 if jsonb_typeof(weights)<>'array' or jsonb_typeof(notes)<>'array' or jsonb_array_length(weights)<>5 or jsonb_array_length(notes)<>5 then raise exception 'Cinco criterios requeridos';end if;
 for i in 0..4 loop
  w:=(weights->>i)::numeric;n:=(notes->>i)::numeric;
  if w is null or n is null or w<0 or w>100 or n<1 or n>5 then raise exception 'Peso o nota fuera de escala';end if;
  total:=total+w;result:=result+w*n;
 end loop;
 if total<>100 then raise exception 'Las ponderaciones deben sumar 100';end if;
 return round(result/5,2);
end $$;
revoke all on function private.eval_score(jsonb,jsonb) from public,anon;
grant execute on function private.eval_score(jsonb,jsonb) to authenticated;

create table public.suppliers (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces(id),
 nit text not null,nit_key text generated always as (regexp_replace(upper(nit),'[.\s-]','','g')) stored,
 name text not null,service text not null,contact text,email text,phone text,
 status text not null check(status in ('Activo','Inactivo','En revisión','Bloqueado')),
 created_at timestamptz not null default now(),unique(workspace_id,nit_key),unique(workspace_id,id)
);
create table public.contracts (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces(id),
 supplier_id uuid not null,title text not null,code text not null,area text not null,owner text not null,
 value numeric(18,2) not null check(value>=0),start_date date not null,end_date date not null check(end_date>=start_date),
 status text not null check(status in ('Borrador','Vigente','En renovación','Finalizado','Cancelado')),notes text,
 created_at timestamptz not null default now(),unique(workspace_id,code),unique(workspace_id,id),unique(workspace_id,id,supplier_id),
 foreign key(workspace_id,supplier_id) references public.suppliers(workspace_id,id)
);
create table public.documents (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces(id),
 supplier_id uuid not null,contract_id uuid,name text not null,type text not null,
 rule text not null check(rule in ('sin_vencimiento','explicito','revision','contrato')),
 issued_date date,due_date date,review_date date,created_at timestamptz not null default now(),unique(workspace_id,id),
 foreign key(workspace_id,supplier_id) references public.suppliers(workspace_id,id),
 foreign key(workspace_id,contract_id,supplier_id) references public.contracts(workspace_id,id,supplier_id),
 check(type<>'RUT' or rule='sin_vencimiento'),
 check((rule='sin_vencimiento' and due_date is null and review_date is null) or
       (rule='revision' and review_date is not null and due_date is null) or
       (rule='explicito' and due_date is not null) or
       (rule='contrato' and due_date is not null and contract_id is not null)),
 check(due_date is null or issued_date is null or due_date>=issued_date)
);
create table public.revisions (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces(id),
 document_id uuid not null,version integer not null check(version>0),filename text not null,
 original_name text not null,size integer not null check(size>0 and size<=10485760),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(document_id,version),foreign key(workspace_id,document_id) references public.documents(workspace_id,id)
);
create table public.obligations (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces(id),contract_id uuid not null,
 title text not null,responsible text not null,due_date date not null,status text not null check(status in ('Pendiente','En proceso','Cumplido')),
 evidence text,closed_date date,created_at timestamptz not null default now(),
 foreign key(workspace_id,contract_id) references public.contracts(workspace_id,id),
 check(status<>'Cumplido' or (nullif(btrim(evidence),'') is not null and closed_date is not null))
);
create table public.evaluations (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces(id),supplier_id uuid not null,contract_id uuid,
 period text not null,date date not null,weights jsonb not null,notes jsonb not null,
 score numeric generated always as(private.eval_score(weights,notes)) stored,comments text,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),unique(workspace_id,id,supplier_id),
 foreign key(workspace_id,supplier_id) references public.suppliers(workspace_id,id),
 foreign key(workspace_id,contract_id,supplier_id) references public.contracts(workspace_id,id,supplier_id)
);
create table public.commitments (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces(id),supplier_id uuid not null,contract_id uuid,evaluation_id uuid,
 title text not null,responsible text not null,due_date date not null,status text not null check(status in ('Pendiente','En proceso','Cumplido')),
 evidence text,closed_date date,created_at timestamptz not null default now(),
 foreign key(workspace_id,supplier_id) references public.suppliers(workspace_id,id),
 foreign key(workspace_id,contract_id,supplier_id) references public.contracts(workspace_id,id,supplier_id),
 foreign key(workspace_id,evaluation_id,supplier_id) references public.evaluations(workspace_id,id,supplier_id),
 check(status<>'Cumplido' or(nullif(btrim(evidence),'') is not null and closed_date is not null))
);
create table public.modifications (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces(id),contract_id uuid not null,
 previous_date date not null,new_date date not null,reason text not null,evidence text not null,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 foreign key(workspace_id,contract_id) references public.contracts(workspace_id,id)
);
create table public.audit (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces(id),
 entity text not null,entity_id uuid not null,action text not null,actor uuid not null references auth.users(id),
 before_data jsonb,after_data jsonb,created_at timestamptz not null default now()
);
create table public.settings(workspace_id uuid primary key references public.workspaces(id),weights jsonb not null default '[30,25,20,15,10]'::jsonb,
 check(private.eval_score(weights,'[1,1,1,1,1]'::jsonb)=20));

do $$ declare t text;begin
 foreach t in array array['suppliers','contracts','documents','revisions','obligations','evaluations','commitments','modifications','audit','settings'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('create policy members_read on public.%I for select to authenticated using(workspace_id=(select private.workspace_id()))',t);
  if t<>'audit' then
   execute format('grant insert on public.%I to authenticated',t);
   execute format('create policy members_insert on public.%I for insert to authenticated with check(workspace_id=(select private.workspace_id()) and (select private.app_role()) in (''admin'',''gestor''))',t);
  end if;
  if t not in ('audit','revisions','evaluations','modifications') then
   execute format('grant update on public.%I to authenticated',t);
   execute format('create policy members_update on public.%I for update to authenticated using(workspace_id=(select private.workspace_id()) and (select private.app_role()) in (''admin'',''gestor'')) with check(workspace_id=(select private.workspace_id()) and (select private.app_role()) in (''admin'',''gestor''))',t);
  end if;
 end loop;
end $$;
drop policy members_insert on public.settings;
drop policy members_update on public.settings;
create policy admin_settings_insert on public.settings for insert to authenticated with check(workspace_id=(select private.workspace_id()) and (select private.app_role())='admin');
create policy admin_settings_update on public.settings for update to authenticated using(workspace_id=(select private.workspace_id()) and (select private.app_role())='admin') with check(workspace_id=(select private.workspace_id()) and (select private.app_role())='admin');

create function private.capture_audit() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then return new;end if;
 if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.workspace_id=new.workspace_id and p.role in ('admin','gestor')) then raise exception 'Sin autorización';end if;
 insert into public.audit(workspace_id,entity,entity_id,action,actor,before_data,after_data)
 values(new.workspace_id,tg_table_name,new.id,tg_op,auth.uid(),case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new));return new;
end $$;
revoke all on function private.capture_audit() from public,anon,authenticated;
do $$declare t text;begin
 foreach t in array array['suppliers','contracts','documents','revisions','obligations','evaluations','commitments','modifications'] loop
  execute format('create trigger capture_audit after insert or update on public.%I for each row execute function private.capture_audit()',t);
 end loop;
end $$;

create index on public.profiles(workspace_id);
create index on public.contracts(workspace_id,supplier_id);
create index on public.contracts(workspace_id,end_date);
create index on public.documents(workspace_id,supplier_id);
create index on public.documents(workspace_id,contract_id,supplier_id);
create index on public.revisions(workspace_id,document_id);
create index on public.obligations(workspace_id,contract_id);
create index on public.evaluations(workspace_id,supplier_id,date);
create index on public.evaluations(workspace_id,contract_id,supplier_id);
create index on public.commitments(workspace_id,supplier_id);
create index on public.commitments(workspace_id,contract_id,supplier_id);
create index on public.commitments(workspace_id,evaluation_id,supplier_id);
create index on public.modifications(workspace_id,contract_id);
create index on public.audit(workspace_id,created_at);

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('contract-documents','contract-documents',false,10485760,array['application/pdf']) on conflict(id) do nothing;
create policy contract_documents_read on storage.objects for select to authenticated using(bucket_id='contract-documents' and (storage.foldername(name))[1]=(select private.workspace_id())::text);
create policy contract_documents_write on storage.objects for insert to authenticated with check(bucket_id='contract-documents' and (storage.foldername(name))[1]=(select private.workspace_id())::text and (select private.app_role()) in ('admin','gestor'));
-- Los archivos son revisiones inmutables: no se habilita upsert, update ni delete.
