"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePerfil } from "@/components/PerfilContext";
import { TIPOS_TAREA, type TipoTarea } from "@/lib/eset-api";

/* ───── tipos locales ───── */
interface Dispositivo { uuid: string; displayName: string; primaryLocalIpAddress?: string; operatingSystem?: { displayName?: string }; lastSyncTime?: string; functionalityStatus?: string }
interface TareaHistorial { id: string; tipo: string; nombre: string; descripcion?: string; comando?: string; directorio?: string; dispositivos_nombres: string[]; estado: string; error_detalle?: string; creado_por_nombre?: string; creado: string }

type Vista = "nueva" | "historial" | "config";

const LABEL_ESTADO: Record<string, { texto: string; clase: string }> = {
  enviada:    { texto: "Enviada",    clase: "bg-green-100 text-green-800" },
  error:      { texto: "Error",      clase: "bg-red-100 text-red-800" },
  completada: { texto: "Completada", clase: "bg-blue-100 text-blue-800" },
};

export default function EsetTareasPage() {
  const { perfil } = usePerfil();
  const esAdmin = perfil?.rol === "administrador";

  const [vista, setVista] = useState<Vista>("nueva");
  const [cargando, setCargando] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);

  /* ── Estado: nueva tarea ── */
  const [tipo, setTipo] = useState<TipoTarea>("RunCommand");
  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [commandLine, setCommandLine] = useState("");
  const [currentDirectory, setCurrentDirectory] = useState("");
  const [restart, setRestart] = useState(false);

  const [scanProfile, setScanProfile] = useState("InDepth");
  const [cleaningEnabled, setCleaningEnabled] = useState(false);
  const [acceptEula, setAcceptEula] = useState(true);
  const [installOptionalUpdates, setInstallOptionalUpdates] = useState(false);
  const [allowReboot, setAllowReboot] = useState(false);

  /* ── Dispositivos ── */
  const [dispositivos, setDispositivos] = useState<Dispositivo[]>([]);
  const [seleccionados, setSeleccionados] = useState<Set<string>>(new Set());
  const [buscandoEquipos, setBuscandoEquipos] = useState(false);
  const [filtroEquipo, setFiltroEquipo] = useState("");

  /* ── Historial ── */
  const [historial, setHistorial] = useState<TareaHistorial[]>([]);

  /* ── Config ── */
  const [cfgRegion, setCfgRegion] = useState("us");
  const [cfgUser, setCfgUser] = useState("");
  const [cfgPass, setCfgPass] = useState("");

  // ── Cargar dispositivos ──
  const cargarDispositivos = useCallback(async () => {
    setBuscandoEquipos(true);
    try {
      const r = await fetch("/api/eset?accion=dispositivos&pageSize=500");
      const d = await r.json();
      if (d.error) { setMensaje({ tipo: "error", texto: d.error }); return; }
      setDispositivos(d.devices ?? []);
    } catch (e: unknown) { setMensaje({ tipo: "error", texto: e instanceof Error ? e.message : "Error al cargar dispositivos" }); }
    finally { setBuscandoEquipos(false); }
  }, []);

  // ── Cargar historial ──
  const cargarHistorial = useCallback(async () => {
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const sb = createClient();
      const { data } = await sb.from("eset_tareas").select("*").order("creado", { ascending: false }).limit(50);
      setHistorial((data as TareaHistorial[]) ?? []);
    } catch {}
  }, []);

  useEffect(() => { if (vista === "historial") cargarHistorial(); }, [vista, cargarHistorial]);

  // ── Toggle selección ──
  const toggleDispositivo = (uuid: string) => {
    setSeleccionados((prev) => {
      const n = new Set(prev);
      if (n.has(uuid)) n.delete(uuid); else n.add(uuid);
      return n;
    });
  };
  const seleccionarTodos = () => {
    if (seleccionados.size === equiposFiltrados.length) setSeleccionados(new Set());
    else setSeleccionados(new Set(equiposFiltrados.map((d) => d.uuid)));
  };

  // ── Filtrar dispositivos ──
  const equiposFiltrados = useMemo(() => {
    if (!filtroEquipo.trim()) return dispositivos;
    const f = filtroEquipo.toLowerCase();
    return dispositivos.filter((d) => d.displayName?.toLowerCase().includes(f) || d.primaryLocalIpAddress?.includes(f));
  }, [dispositivos, filtroEquipo]);

  // ── Enviar tarea ──
  const enviarTarea = async () => {
    if (!nombre.trim()) { setMensaje({ tipo: "error", texto: "Ingresá un nombre para la tarea." }); return; }
    if (seleccionados.size === 0) { setMensaje({ tipo: "error", texto: "Seleccioná al menos un dispositivo." }); return; }
    if (tipo === "RunCommand" && !commandLine.trim()) { setMensaje({ tipo: "error", texto: "Ingresá el comando a ejecutar." }); return; }

    setCargando(true); setMensaje(null);
    const dispositivosArr = Array.from(seleccionados);
    const nombresArr = dispositivosArr.map((u) => dispositivos.find((d) => d.uuid === u)?.displayName ?? u);

    try {
      const r = await fetch("/api/eset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accion: "crear_tarea",
          tipo, nombre, descripcion,
          dispositivos: dispositivosArr,
          dispositivos_nombres: nombresArr,
          commandLine, currentDirectory,
          restart, scanProfile, cleaningEnabled,
          acceptEula, installOptionalUpdates, allowReboot,
        }),
      });
      const d = await r.json();
      if (d.error) { setMensaje({ tipo: "error", texto: d.error }); }
      else {
        setMensaje({ tipo: "ok", texto: `Tarea "${nombre}" enviada correctamente a ${seleccionados.size} equipo(s).` });
        setNombre(""); setDescripcion(""); setCommandLine(""); setCurrentDirectory(""); setSeleccionados(new Set());
      }
    } catch (e: unknown) { setMensaje({ tipo: "error", texto: e instanceof Error ? e.message : "Error al crear la tarea" }); }
    finally { setCargando(false); }
  };

  // ── Guardar config ──
  const guardarConfig = async () => {
    if (!cfgUser || !cfgPass) { setMensaje({ tipo: "error", texto: "Completá usuario y contraseña de la API." }); return; }
    setCargando(true); setMensaje(null);
    try {
      const r = await fetch("/api/eset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "guardar_config", region: cfgRegion, api_user: cfgUser, api_password: cfgPass }),
      });
      const d = await r.json();
      if (d.error) setMensaje({ tipo: "error", texto: d.error });
      else setMensaje({ tipo: "ok", texto: "Configuración guardada. Podés probar la conexión cargando los dispositivos." });
    } catch (e: unknown) { setMensaje({ tipo: "error", texto: e instanceof Error ? e.message : "Error al guardar" }); }
    finally { setCargando(false); }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-display font-bold">Tareas ESET</h1>
          <p className="text-sm text-ink/60 mt-0.5">Crear y ejecutar tareas en los endpoints vía ESET PROTECT</p>
        </div>
        <div className="flex gap-2">
          {(["nueva", "historial", ...(esAdmin ? ["config" as const] : [])] as Vista[]).map((v) => (
            <button key={v} onClick={() => setVista(v)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${vista === v ? "bg-brand text-white" : "bg-line/10 text-ink/70 hover:bg-line/20"}`}>
              {v === "nueva" ? "Nueva tarea" : v === "historial" ? "Historial" : "Configuración"}
            </button>
          ))}
        </div>
      </div>

      {/* Mensaje */}
      {mensaje && (
        <div className={`rounded-lg px-4 py-3 text-sm ${mensaje.tipo === "ok" ? "bg-green-50 text-green-800 border border-green-200" : "bg-red-50 text-red-800 border border-red-200"}`}>
          {mensaje.texto}
          <button onClick={() => setMensaje(null)} className="float-right font-bold">×</button>
        </div>
      )}

      {/* ═══ NUEVA TAREA ═══ */}
      {vista === "nueva" && (
        <div className="grid gap-6 lg:grid-cols-[1fr,1fr]">
          {/* Columna izquierda: configuración de tarea */}
          <div className="space-y-4">
            <div className="rounded-xl border border-line/15 bg-surface p-5 space-y-4">
              <h2 className="font-display font-semibold text-lg">Definir tarea</h2>

              {/* Tipo de tarea */}
              <div>
                <label className="block text-sm font-medium mb-1">Tipo de tarea</label>
                <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoTarea)}
                  className="w-full rounded-lg border border-line/20 bg-surface px-3 py-2 text-sm">
                  {Object.entries(TIPOS_TAREA).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </div>

              {/* Nombre */}
              <div>
                <label className="block text-sm font-medium mb-1">Nombre de la tarea</label>
                <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Instalar agente Accusys"
                  className="w-full rounded-lg border border-line/20 bg-surface px-3 py-2 text-sm" />
              </div>

              {/* Descripción */}
              <div>
                <label className="block text-sm font-medium mb-1">Descripción <span className="text-ink/40">(opcional)</span></label>
                <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Descripción breve"
                  className="w-full rounded-lg border border-line/20 bg-surface px-3 py-2 text-sm" />
              </div>

              {/* ── Parámetros según tipo ── */}
              {tipo === "RunCommand" && (
                <div className="space-y-3 pt-2 border-t border-line/10">
                  <p className="text-xs text-ink/50">Se ejecuta como Local System (Windows) o root (Linux). No tiene acceso a GUI.</p>
                  <div>
                    <label className="block text-sm font-medium mb-1">Comando</label>
                    <textarea value={commandLine} onChange={(e) => setCommandLine(e.target.value)} rows={3}
                      placeholder={'Ej: powershell -ExecutionPolicy Bypass -File "C:\\\\scripts\\\\instalar.ps1"'}
                      className="w-full rounded-lg border border-line/20 bg-surface px-3 py-2 text-sm font-mono" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Directorio de trabajo <span className="text-ink/40">(opcional)</span></label>
                    <input value={currentDirectory} onChange={(e) => setCurrentDirectory(e.target.value)} placeholder="C:\\Windows\\Temp"
                      className="w-full rounded-lg border border-line/20 bg-surface px-3 py-2 text-sm font-mono" />
                  </div>
                </div>
              )}

              {tipo === "OnDemandScan" && (
                <div className="space-y-3 pt-2 border-t border-line/10">
                  <div>
                    <label className="block text-sm font-medium mb-1">Perfil de análisis</label>
                    <select value={scanProfile} onChange={(e) => setScanProfile(e.target.value)}
                      className="w-full rounded-lg border border-line/20 bg-surface px-3 py-2 text-sm">
                      <option value="InDepth">En profundidad</option>
                      <option value="Smart">Smart</option>
                      <option value="ContextMenu">Menú contextual</option>
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={cleaningEnabled} onChange={(e) => setCleaningEnabled(e.target.checked)} />
                    Habilitar limpieza automática
                  </label>
                </div>
              )}

              {tipo === "ShutdownComputer" && (
                <div className="pt-2 border-t border-line/10">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={restart} onChange={(e) => setRestart(e.target.checked)} />
                    Reiniciar en vez de apagar
                  </label>
                </div>
              )}

              {tipo === "SystemUpdate" && (
                <div className="space-y-2 pt-2 border-t border-line/10">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={acceptEula} onChange={(e) => setAcceptEula(e.target.checked)} />
                    Aceptar EULA automáticamente
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={installOptionalUpdates} onChange={(e) => setInstallOptionalUpdates(e.target.checked)} />
                    Instalar actualizaciones opcionales
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={allowReboot} onChange={(e) => setAllowReboot(e.target.checked)} />
                    Permitir reinicio si es necesario
                  </label>
                </div>
              )}

              {!TIPOS_TAREA[tipo].conParametros && (
                <p className="text-xs text-ink/50 pt-2 border-t border-line/10">
                  Esta tarea no requiere parámetros adicionales. Se ejecutará de inmediato en los equipos seleccionados.
                </p>
              )}
            </div>

            {/* Botón enviar */}
            <button onClick={enviarTarea} disabled={cargando || !esAdmin}
              className="w-full rounded-lg bg-brand text-white font-semibold py-2.5 text-sm hover:bg-brand/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
              {cargando ? "Enviando…" : `Ejecutar tarea en ${seleccionados.size} equipo(s)`}
            </button>
            {!esAdmin && <p className="text-xs text-amber-600">Solo administradores pueden crear tareas.</p>}
          </div>

          {/* Columna derecha: selección de dispositivos */}
          <div className="rounded-xl border border-line/15 bg-surface p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-lg">Dispositivos</h2>
              <button onClick={cargarDispositivos} disabled={buscandoEquipos}
                className="rounded-lg bg-line/10 px-3 py-1.5 text-sm font-medium hover:bg-line/20 disabled:opacity-50 transition-colors">
                {buscandoEquipos ? "Cargando…" : dispositivos.length ? "Recargar" : "Cargar equipos"}
              </button>
            </div>

            {dispositivos.length > 0 && (
              <>
                <div className="flex gap-2">
                  <input value={filtroEquipo} onChange={(e) => setFiltroEquipo(e.target.value)} placeholder="Filtrar por nombre o IP…"
                    className="flex-1 rounded-lg border border-line/20 bg-surface px-3 py-1.5 text-sm" />
                  <button onClick={seleccionarTodos} className="rounded-lg bg-line/10 px-3 py-1.5 text-xs font-medium hover:bg-line/20 transition-colors whitespace-nowrap">
                    {seleccionados.size === equiposFiltrados.length ? "Deseleccionar" : "Seleccionar todos"}
                  </button>
                </div>
                <p className="text-xs text-ink/50">{seleccionados.size} de {dispositivos.length} seleccionado(s)</p>
              </>
            )}

            <div className="max-h-[28rem] overflow-y-auto space-y-1">
              {dispositivos.length === 0 && !buscandoEquipos && (
                <p className="text-sm text-ink/50 py-8 text-center">Hacé clic en &quot;Cargar equipos&quot; para traer los dispositivos de ESET PROTECT.</p>
              )}
              {equiposFiltrados.map((d) => (
                <label key={d.uuid} className={`flex items-start gap-3 rounded-lg px-3 py-2 cursor-pointer transition-colors ${seleccionados.has(d.uuid) ? "bg-brand/5 border border-brand/20" : "hover:bg-line/5 border border-transparent"}`}>
                  <input type="checkbox" checked={seleccionados.has(d.uuid)} onChange={() => toggleDispositivo(d.uuid)} className="mt-0.5 accent-brand" />
                  <div className="min-w-0 flex-1">
                    <span className="text-sm font-medium block truncate">{d.displayName}</span>
                    <span className="text-xs text-ink/50 block">
                      {[d.primaryLocalIpAddress, d.operatingSystem?.displayName].filter(Boolean).join(" · ")}
                    </span>
                  </div>
                  {d.functionalityStatus && (
                    <span className={`shrink-0 mt-0.5 w-2 h-2 rounded-full ${d.functionalityStatus === "DEVICE_FUNCTIONALITY_STATUS_OK" ? "bg-green-500" : d.functionalityStatus === "DEVICE_FUNCTIONALITY_STATUS_ATTENTION_REQUIRED" ? "bg-red-500" : "bg-amber-500"}`} title={d.functionalityStatus.replace("DEVICE_FUNCTIONALITY_STATUS_", "")} />
                  )}
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ═══ HISTORIAL ═══ */}
      {vista === "historial" && (
        <div className="rounded-xl border border-line/15 bg-surface overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-line/5 border-b border-line/15">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium">Tarea</th>
                <th className="px-4 py-2.5 text-left font-medium">Tipo</th>
                <th className="px-4 py-2.5 text-left font-medium">Equipos</th>
                <th className="px-4 py-2.5 text-left font-medium">Estado</th>
                <th className="px-4 py-2.5 text-left font-medium">Creada por</th>
                <th className="px-4 py-2.5 text-left font-medium">Fecha</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/10">
              {historial.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-ink/50">No hay tareas registradas.</td></tr>
              )}
              {historial.map((t) => {
                const est = LABEL_ESTADO[t.estado] ?? { texto: t.estado, clase: "bg-gray-100 text-gray-700" };
                return (
                  <tr key={t.id} className="hover:bg-line/[0.03]">
                    <td className="px-4 py-2.5">
                      <span className="font-medium">{t.nombre}</span>
                      {t.comando && <span className="block text-xs text-ink/50 font-mono truncate max-w-[16rem]">{t.comando}</span>}
                      {t.error_detalle && <span className="block text-xs text-red-600 truncate max-w-[16rem]">{t.error_detalle}</span>}
                    </td>
                    <td className="px-4 py-2.5 text-ink/70">{TIPOS_TAREA[t.tipo as TipoTarea]?.label ?? t.tipo}</td>
                    <td className="px-4 py-2.5">
                      <span className="text-ink/70">{t.dispositivos_nombres?.slice(0, 3).join(", ")}</span>
                      {(t.dispositivos_nombres?.length ?? 0) > 3 && <span className="text-ink/40"> +{t.dispositivos_nombres.length - 3}</span>}
                    </td>
                    <td className="px-4 py-2.5"><span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${est.clase}`}>{est.texto}</span></td>
                    <td className="px-4 py-2.5 text-ink/70">{t.creado_por_nombre ?? "—"}</td>
                    <td className="px-4 py-2.5 text-ink/60 whitespace-nowrap">{new Date(t.creado).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ═══ CONFIGURACIÓN ═══ */}
      {vista === "config" && esAdmin && (
        <div className="rounded-xl border border-line/15 bg-surface p-5 max-w-lg space-y-4">
          <h2 className="font-display font-semibold text-lg">Configuración de ESET Connect</h2>
          <p className="text-sm text-ink/60">
            Ingresá las credenciales del usuario API de ESET PROTECT Cloud. Debe ser un usuario dedicado con 2FA habilitado y permisos de Automation.
          </p>
          <div>
            <label className="block text-sm font-medium mb-1">Región</label>
            <select value={cfgRegion} onChange={(e) => setCfgRegion(e.target.value)}
              className="w-full rounded-lg border border-line/20 bg-surface px-3 py-2 text-sm">
              <option value="us">US (Estados Unidos)</option>
              <option value="eu">EU (Europa)</option>
              <option value="de">DE (Alemania)</option>
              <option value="jpn">JPN (Japón)</option>
              <option value="ca">CA (Canadá)</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Usuario API</label>
            <input value={cfgUser} onChange={(e) => setCfgUser(e.target.value)} placeholder="usuario-api@empresa.com"
              className="w-full rounded-lg border border-line/20 bg-surface px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Contraseña API</label>
            <input type="password" value={cfgPass} onChange={(e) => setCfgPass(e.target.value)} placeholder="••••••••"
              className="w-full rounded-lg border border-line/20 bg-surface px-3 py-2 text-sm" />
          </div>
          <button onClick={guardarConfig} disabled={cargando}
            className="rounded-lg bg-brand text-white font-semibold px-5 py-2 text-sm hover:bg-brand/90 disabled:opacity-50 transition-colors">
            {cargando ? "Guardando…" : "Guardar configuración"}
          </button>
        </div>
      )}
    </div>
  );
}
