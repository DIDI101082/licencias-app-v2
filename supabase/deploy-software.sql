-- ==========================================================
-- Deploy de software via agente Accusys
-- Extiende el sistema de órdenes remotas existente (ordenes.sql)
-- Ejecutar en Supabase > SQL Editor. Se puede correr más de una vez.
-- ==========================================================

-- 1. Agregar columna 'comando' a inv_ordenes para almacenar el comando a ejecutar en deploys
alter table public.inv_ordenes add column if not exists comando text;

-- 2. Tabla de configuración del repositorio de instaladores
create table if not exists public.deploy_config (
  id            int primary key default 1 check (id = 1),  -- singleton
  repo_url      text,                                       -- URL base del repo (ej: https://raw.githubusercontent.com/org/repo/main)
  repo_tipo     text not null default 'github',             -- github | gitlab | url_directa
  actualizado   timestamptz not null default now(),
  actualizado_por uuid references auth.users(id)
);

alter table public.deploy_config enable row level security;

drop policy if exists "ver_deploy_config"     on public.deploy_config;
drop policy if exists "upsert_deploy_config"  on public.deploy_config;

create policy "ver_deploy_config" on public.deploy_config
  for select using (puede_ver('inventario'));

create policy "upsert_deploy_config" on public.deploy_config
  for all using (
    puede_ver('inventario') and coalesce(mi_rol(), '') = 'administrador'
  ) with check (
    puede_ver('inventario') and coalesce(mi_rol(), '') = 'administrador'
  );

-- Insertar configuración por defecto si no existe
insert into public.deploy_config (id, repo_url, repo_tipo) values (1, null, 'github')
on conflict (id) do nothing;

-- -------------------------------------------------------
-- 3. Función para crear una orden de deploy de software
-- -------------------------------------------------------
create or replace function public.inv_crear_orden_deploy(
  p_dispositivo_id uuid,
  p_comando text,
  p_nombre_tarea text default null
) returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_nombre text;
  v_id bigint;
begin
  if not (puede_ver('inventario') and coalesce(mi_rol(), '') in ('administrador', 'lectura_escritura')) then
    raise exception 'Sin permiso para crear órdenes de deploy';
  end if;
  -- Solo una orden de deploy pendiente/ejecutando por equipo a la vez
  if exists (
    select 1 from inv_ordenes
    where dispositivo_id = p_dispositivo_id and tipo = 'deploy_software' and estado in ('pendiente', 'ejecutando')
  ) then
    raise exception 'Ya hay un deploy en curso para este equipo';
  end if;
  select coalesce(nullif(nombre, ''), email) into v_nombre from perfiles where id = auth.uid();
  insert into inv_ordenes (dispositivo_id, tipo, comando, creada_por, creada_por_nombre, detalle)
    values (
      p_dispositivo_id,
      'deploy_software',
      p_comando,
      auth.uid(),
      v_nombre,
      case when p_nombre_tarea is not null
           then jsonb_build_object('nombre_tarea', p_nombre_tarea)
           else null end
    )
    returning id into v_id;
  return v_id;
end $$;
revoke all on function public.inv_crear_orden_deploy(uuid, text, text) from public, anon;
grant execute on function public.inv_crear_orden_deploy(uuid, text, text) to authenticated;

-- -------------------------------------------------------
-- 4. Reemplazar inv_ordenes_pendientes para incluir el comando
--    (backward-compatible: agentes viejos ignoran el campo extra)
-- -------------------------------------------------------
create or replace function public.inv_ordenes_pendientes(
  p_token text, p_uuid text, p_hostname text
) returns table (id bigint, tipo text, comando text) language plpgsql security definer set search_path = public as $$
declare
  v_uuid text;
  v_disp_id uuid;
begin
  if not exists (select 1 from inv_agente_config where token = p_token) then
    raise exception 'Token de agente inválido';
  end if;
  v_uuid := nullif(trim(p_uuid), '');
  if v_uuid is null or v_uuid ~* '^(0|f|-)+$' then v_uuid := nullif(trim(p_hostname), ''); end if;
  select d.id into v_disp_id from inv_dispositivos d where d.uuid_equipo = v_uuid;
  if v_disp_id is null then return; end if;

  -- Marcar como ejecutando las que están pendientes
  update inv_ordenes set estado = 'ejecutando'
  where dispositivo_id = v_disp_id and estado = 'pendiente';

  return query
    select o.id, o.tipo, o.comando from inv_ordenes o
    where o.dispositivo_id = v_disp_id and o.estado = 'ejecutando'
    order by o.creada;
end $$;
revoke all on function public.inv_ordenes_pendientes(text, text, text) from public;
grant execute on function public.inv_ordenes_pendientes(text, text, text) to anon, authenticated;

-- -------------------------------------------------------
-- 5. Vista para historial de deploys (simplifica consultas del frontend)
-- -------------------------------------------------------
create or replace view public.v_deploy_historial as
select
  o.id,
  o.dispositivo_id,
  d.hostname,
  d.ip,
  d.so_nombre,
  o.comando,
  coalesce((o.detalle->>'nombre_tarea'), 'Deploy #' || o.id) as nombre_tarea,
  o.estado,
  o.resultado,
  o.creada,
  o.creada_por_nombre,
  o.ejecutada
from inv_ordenes o
join inv_dispositivos d on d.id = o.dispositivo_id
where o.tipo = 'deploy_software'
order by o.creada desc;

-- RLS: la vista hereda los permisos de las tablas base, pero para que funcione
-- con el cliente de Supabase la exponemos como segura
grant select on public.v_deploy_historial to authenticated;
