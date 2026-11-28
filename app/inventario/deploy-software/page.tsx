"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePerfil } from "@/components/PerfilContext";

/* ───── tipos ───── */
interface Dispositivo {
  id: string;
  hostname: string;
  ip: string | null;
  so_nombre: string | null;
  ultimo_reporte: string | null;
  estado_registro: string;
}

interface DeployHistorial {
  id: number;
  hostname: string;
  ip: string | null;
  so_nombre: string | null;
  comando: string | null;
  nombre_tarea: string;
  estado: string;
  resultado: string | null;
  creada: string;
  creada_por_nombre: string | null;
  ejecutada: string | null;
}

interface DeployConfig {
  repo_url: string | null;
  repo_tipo: string;
}

type Vista = "deploy" | "historial" | "config";

/* ───── Plantillas de deploy ───── */
interface PlantillaDeploy {
  id: string;
  nombre: string;
  icono: string;
  descripcion: string;
  campos: { key: string; label: string; placeholder: string; tipo?: "text" | "textarea"; requerido?: boolean }[];
  generarComando: (vals: Record<string, string>) => { comando: string; nombreTarea: string };
}

const PLANTILLAS_DEPLOY: PlantillaDeploy[] = [
  {
    id: "msi_url",
    nombre: "MSI desde URL",
    icono: "📦",
    descripcion: "Descarga un .msi y lo instala de forma silenciosa.",
    campos: [
      { key: "url", label: "URL del instalador (.msi)", placeholder: "https://ejemplo.com/app.msi", requerido: true },
      { key: "params", label: "Parámetros extra de msiexec", placeholder: "/qn /norestart PROPERTY=valor" },
    ],
    generarComando: (v) => ({
      comando: `powershell -ExecutionPolicy Bypass -Command "$f = Join-Path $env:TEMP 'deploy_install.msi'; Invoke-WebRequest -Uri '${v.url}' -OutFile $f -UseBasicParsing; Start-Process msiexec -ArgumentList '/i',$f,'${v.params || "/qn /norestart"}' -Wait -NoNewWindow; Remove-Item $f -Force"`,
      nombreTarea: `Instalar MSI: ${v.url?.split("/").pop() ?? "paquete"}`,
    }),
  },
  {
    id: "exe_url",
    nombre: "EXE desde URL",
    icono: "⬇️",
    descripcion: "Descarga un ejecutable y lo ejecuta con parámetros silenciosos.",
    campos: [
      { key: "url", label: "URL del instalador (.exe)", placeholder: "https://ejemplo.com/setup.exe", requerido: true },
      { key: "params", label: "Parámetros silenciosos", placeholder: "/S /silent /quiet", requerido: true },
    ],
    generarComando: (v) => ({
      comando: `powershell -ExecutionPolicy Bypass -Command "$f = Join-Path $env:TEMP 'deploy_setup.exe'; Invoke-WebRequest -Uri '${v.url}' -OutFile $f -UseBasicParsing; Start-Process $f -ArgumentList '${v.params || "/S"}' -Wait -NoNewWindow; Remove-Item $f -Force"`,
      nombreTarea: `Instalar EXE: ${v.url?.split("/").pop() ?? "setup"}`,
    }),
  },
  {
    id: "repo",
    nombre: "Desde repositorio",
    icono: "🗄️",
    descripcion: "Descarga e instala un paquete desde el repositorio Git configurado.",
    campos: [
      { key: "archivo", label: "Nombre del archivo en el repo", placeholder: "instaladores/7zip-x64.msi", requerido: true },
      { key: "params", label: "Parámetros de instalación", placeholder: "/qn /norestart (MSI) o /S (EXE)" },
    ],
    generarComando: (v) => {
      const ext = (v.archivo ?? "").toLowerCase().split(".").pop();
      const isMsi = ext === "msi";
      return {
        comando: `powershell -ExecutionPolicy Bypass -Command "$f = Join-Path $env:TEMP '${v.archivo?.split("/").pop() ?? "installer"}'; Invoke-WebRequest -Uri ('__REPO_URL__/${v.archivo}') -OutFile $f -UseBasicParsing; ${isMsi ? `Start-Process msiexec -ArgumentList '/i',$f,'${v.params || "/qn /norestart"}' -Wait -NoNewWindow` : `Start-Process $f -ArgumentList '${v.params || "/S"}' -Wait -NoNewWindow`}; Remove-Item $f -Force"`,
        nombreTarea: `Repo: ${v.archivo?.split("/").pop() ?? "paquete"}`,
      };
    },
  },
  {
    id: "choco",
    nombre: "Chocolatey instalar",
    icono: "🍫",
    descripcion: "Instala un paquete con Chocolatey (debe estar instalado).",
    campos: [
      { key: "paquete", label: "Nombre del paquete", placeholder: "googlechrome, 7zip, vlc, adobereader", requerido: true },
      { key: "version", label: "Versión específica (opcional)", placeholder: "115.0.5790.110" },
    ],
    generarComando: (v) => ({
      comando: `choco install ${v.paquete} -y${v.version ? ` --version=${v.version}` : ""} --no-progress`,
      nombreTarea: `Choco: instalar ${v.paquete}`,
    }),
  },
  {
    id: "choco_uninstall",
    nombre: "Chocolatey desinstalar",
    icono: "🗑️",
    descripcion: "Desinstala un paquete con Chocolatey.",
    campos: [
      { key: "paquete", label: "Nombre del paquete", placeholder: "googlechrome, 7zip, vlc", requerido: true },
    ],
    generarComando: (v) => ({
      comando: `choco uninstall ${v.paquete} -y --no-progress`,
      nombreTarea: `Choco: desinstalar ${v.paquete}`,
    }),
  },
  {
    id: "winget",
    nombre: "Winget instalar",
    icono: "🪟",
    descripcion: "Instala una app desde el catálogo de Winget.",
    campos: [
      { key: "paquete", label: "ID del paquete Winget", placeholder: "Google.Chrome, Mozilla.Firefox, 7zip.7zip", requerido: true },
    ],
    generarComando: (v) => ({
      comando: `winget install --id ${v.paquete} --silent --accept-package-agreements --accept-source-agreements`,
      nombreTarea: `Winget: instalar ${v.paquete}`,
    }),
  },
  {
    id: "winget_uninstall",
    nombre: "Winget desinstalar",
    icono: "❌",
    descripcion: "Desinstala una aplicación con Winget.",
    campos: [
      { key: "paquete", label: "ID del paquete Winget", placeholder: "Google.Chrome, Mozilla.Firefox", requerido: true },
    ],
    generarComando: (v) => ({
      comando: `winget uninstall --id ${v.paquete} --silent`,
      nombreTarea: `Winget: desinstalar ${v.paquete}`,
    }),
  },
  {
    id: "ps_script",
    nombre: "Script PowerShell",
    icono: "📜",
    descripcion: "Descarga y ejecuta un script .ps1 desde una URL.",
    campos: [
      { key: "url", label: "URL del script (.ps1)", placeholder: "https://ejemplo.com/deploy.ps1", requerido: true },
      { key: "params", label: "Parámetros del script", placeholder: "-Param1 valor1 -Param2 valor2" },
    ],
    generarComando: (v) => ({
      comando: `powershell -ExecutionPolicy Bypass -Command "Invoke-WebRequest -Uri '${v.url}' -OutFile '$env:TEMP\\deploy_script.ps1' -UseBasicParsing; & '$env:TEMP\\deploy_script.ps1' ${v.params || ''}; Remove-Item '$env:TEMP\\deploy_script.ps1' -Force"`,
      nombreTarea: `Script PS: ${v.url?.split("/").pop() ?? "script"}`,
    }),
  },
  {
    id: "ps_inline",
    nombre: "Comando PowerShell",
    icono: "⚡",
    descripcion: "Ejecuta un comando PowerShell personalizado directamente.",
    campos: [
      { key: "script", label: "Comando o script inline", placeholder: "Get-Service | Where-Object {$_.Status -eq 'Running'}", tipo: "textarea", requerido: true },
    ],
    generarComando: (v) => ({
      comando: `powershell -ExecutionPolicy Bypass -Command "${(v.script ?? "").replace(/"/g, '\\"')}"`,
      nombreTarea: `PS: ${(v.script ?? "").substring(0, 40)}…`,
    }),
  },
  {
    id: "msi_red",
    nombre: "MSI desde red",
    icono: "🗂️",
    descripcion: "Instala un .msi desde una carpeta compartida (UNC).",
    campos: [
      { key: "ruta", label: "Ruta UNC del instalador", placeholder: "\\\\fileserver\\software\\app.msi", requerido: true },
      { key: "params", label: "Parámetros extra de msiexec", placeholder: "/qn /norestart" },
    ],
    generarComando: (v) => ({
      comando: `msiexec /i "${v.ruta}" ${v.params || "/qn /norestart"}`,
      nombreTarea: `Red: ${v.ruta?.split("\\").pop() ?? "paquete"}`,
    }),
  },
];

/* ───── labels de estado ───── */
const LABEL_ESTADO: Record<string, { texto: string; clase: string }> = {
  pendiente:  { texto: "Pendiente",  clase: "bg-amber-100 text-amber-800" },
  ejecutando: { texto: "Ejecutando", clase: "bg-blue-100 text-blue-800" },
  completada: { texto: "Completada", clase: "bg-green-100 text-green-800" },
  error:      { texto: "Error",      clase: "bg-red-100 text-red-800" },
};

/* ═══════════════════════════════════════════════════════════ */

export default function DeploySoftwarePage() {
  const { perfil } = usePerfil();
  const esAdmin = perfil?.rol === "administrador" || perfil?.rol === "lectura_escritura";

  const [vista, setVista] = useState<Vista>("deploy");
  const [cargando, setCargando] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);

  /* ── Estado: deploy ── */
  const [plantillaSel, setPlantillaSel] = useState<string | null>(null);
  const [camposDeploy, setCamposDeploy] = useState<Record<string, string>>({});

  /* ── Dispositivos ── */
  const [dispositivos, setDispositivos] = useState<Dispositivo[]>([]);
  const [seleccionados, setSeleccionados] = useState<Set<string>>(new Set());
  const [buscandoEquipos, setBuscandoEquipos] = useState(false);
  const [filtroEquipo, setFiltroEquipo] = useState("");

  /* ── Historial ── */
  const [historial, setHistorial] = useState<DeployHistorial[]>([]);

  /* ── Stats dashboard ── */
  interface DeployStats {
    total: number;
    completados: number;
    pendientes: number;
    ejecutando: number;
    errores: number;
    tasaExito: number;
    ultimoDeploy: string | null;
    equiposUnicos: number;
  }
  const stats: DeployStats = useMemo(() => {
    const total = historial.length;
    const completados = historial.filter((h) => h.estado === "completada").length;
    const pendientes = historial.filter((h) => h.estado === "pendiente").length;
    const ejecutando = historial.filter((h) => h.estado === "ejecutando").length;
    const errores = historial.filter((h) => h.estado === "error").length;
    const tasaExito = total > 0 ? Math.round((completados / total) * 100) : 0;
    const ultimoDeploy = historial.length > 0 ? historial[0].creada : null;
    const equiposUnicos = new Set(historial.map((h) => h.hostname)).size;
    return { total, completados, pendientes, ejecutando, errores, tasaExito, ultimoDeploy, equiposUnicos };
  }, [historial]);

  /* ── Config repo ── */
  const [config, setConfig] = useState<DeployConfig>({ repo_url: null, repo_tipo: "github" });
  const [cfgRepoUrl, setCfgRepoUrl] = useState("");
  const [cfgRepoTipo, setCfgRepoTipo] = useState("github");

  // ── Cargar dispositivos del agente ──
  const cargarDispositivos = useCallback(async () => {
    setBuscandoEquipos(true);
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const sb = createClient();
      const { data, error } = await sb
        .from("inv_dispositivos")
        .select("id, hostname, ip, so_nombre, ultimo_reporte, estado_registro")
        .eq("estado_registro", "aprobado")
        .order("hostname");
      if (error) { setMensaje({ tipo: "error", texto: error.message }); return; }
      setDispositivos((data ?? []) as Dispositivo[]);
    } catch (e: unknown) {
      setMensaje({ tipo: "error", texto: e instanceof Error ? e.message : "Error al cargar dispositivos" });
    } finally { setBuscandoEquipos(false); }
  }, []);

  // ── Cargar historial de deploys ──
  const cargarHistorial = useCallback(async () => {
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const sb = createClient();
      const { data } = await sb
        .from("v_deploy_historial")
        .select("*")
        .limit(100);
      setHistorial((data as DeployHistorial[]) ?? []);
    } catch {}
  }, []);

  // ── Cargar config ──
  const cargarConfig = useCallback(async () => {
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const sb = createClient();
      const { data } = await sb.from("deploy_config").select("repo_url, repo_tipo").single();
      if (data) {
        setConfig(data as DeployConfig);
        setCfgRepoUrl(data.repo_url ?? "");
        setCfgRepoTipo(data.repo_tipo ?? "github");
      }
    } catch {}
  }, []);

  // ── Auto-cargar dispositivos, historial y config al entrar ──
  useEffect(() => { cargarDispositivos(); cargarHistorial(); cargarConfig(); }, [cargarDispositivos, cargarHistorial, cargarConfig]);
  useEffect(() => { if (vista === "historial") cargarHistorial(); }, [vista, cargarHistorial]);

  // ── Toggle selección ──
  const toggleDispositivo = (id: string) => {
    setSeleccionados((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  // ── Filtrar dispositivos ──
  const equiposFiltrados = useMemo(() => {
    if (!filtroEquipo.trim()) return dispositivos;
    const f = filtroEquipo.toLowerCase();
    return dispositivos.filter((d) =>
      d.hostname?.toLowerCase().includes(f) || d.ip?.includes(f) || d.so_nombre?.toLowerCase().includes(f)
    );
  }, [dispositivos, filtroEquipo]);

  const seleccionarTodos = () => {
    if (seleccionados.size === equiposFiltrados.length) setSeleccionados(new Set());
    else setSeleccionados(new Set(equiposFiltrados.map((d) => d.id)));
  };

  // ── Tiempo relativo ──
  const tiempoRelativo = (iso: string | null) => {
    if (!iso) return "nunca";
    const ms = Date.now() - new Date(iso).getTime();
    const min = Math.floor(ms / 60000);
    if (min < 1) return "justo ahora";
    if (min < 60) return `hace ${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `hace ${h}h`;
    return `hace ${Math.floor(h / 24)}d`;
  };

  // ── Enviar deploy ──
  const enviarDeploy = async () => {
    if (!plantillaSel) { setMensaje({ tipo: "error", texto: "Seleccioná una plantilla de deploy." }); return; }
    if (seleccionados.size === 0) { setMensaje({ tipo: "error", texto: "Seleccioná al menos un equipo." }); return; }

    const plantilla = PLANTILLAS_DEPLOY.find((p) => p.id === plantillaSel);
    if (!plantilla) return;

    // Validar campos requeridos
    for (const c of plantilla.campos) {
      if (c.requerido && !camposDeploy[c.key]?.trim()) {
        setMensaje({ tipo: "error", texto: `Completá el campo "${c.label}".` }); return;
      }
    }

    const { comando: cmdBase, nombreTarea } = plantilla.generarComando(camposDeploy);
    // Reemplazar __REPO_URL__ si la plantilla es "repo"
    const comando = config.repo_url ? cmdBase.replace("__REPO_URL__", config.repo_url) : cmdBase;

    if (plantillaSel === "repo" && !config.repo_url) {
      setMensaje({ tipo: "error", texto: "Configurá la URL del repositorio en la pestaña Configuración antes de usar esta plantilla." }); return;
    }

    setCargando(true); setMensaje(null);
    const dispositivosArr = Array.from(seleccionados);
    let ok = 0; let errores: string[] = [];

    try {
      const { createClient } = await import("@/lib/supabase/client");
      const sb = createClient();
      for (const dispId of dispositivosArr) {
        const { error } = await sb.rpc("inv_crear_orden_deploy", {
          p_dispositivo_id: dispId,
          p_comando: comando,
          p_nombre_tarea: nombreTarea,
        });
        if (error) {
          const host = dispositivos.find((d) => d.id === dispId)?.hostname ?? dispId;
          errores.push(`${host}: ${error.message}`);
        } else { ok++; }
      }

      if (errores.length > 0 && ok === 0) {
        setMensaje({ tipo: "error", texto: errores.join("\n") });
      } else if (errores.length > 0) {
        setMensaje({ tipo: "ok", texto: `Deploy enviado a ${ok} equipo(s). Errores: ${errores.join("; ")}` });
      } else {
        setMensaje({ tipo: "ok", texto: `Deploy "${nombreTarea}" enviado a ${ok} equipo(s). Los equipos lo ejecutarán en su próximo ciclo de agente.` });
        setSeleccionados(new Set());
      }
    } catch (e: unknown) {
      setMensaje({ tipo: "error", texto: e instanceof Error ? e.message : "Error al crear deploy" });
    } finally { setCargando(false); }
  };

  // ── Guardar config ──
  const guardarConfig = async () => {
    setCargando(true); setMensaje(null);
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const sb = createClient();
      const { error } = await sb.from("deploy_config").upsert({
        id: 1,
        repo_url: cfgRepoUrl.trim() || null,
        repo_tipo: cfgRepoTipo,
        actualizado: new Date().toISOString(),
      });
      if (error) setMensaje({ tipo: "error", texto: error.message });
      else {
        setMensaje({ tipo: "ok", texto: "Configuración de repositorio guardada." });
        setConfig({ repo_url: cfgRepoUrl.trim() || null, repo_tipo: cfgRepoTipo });
      }
    } catch (e: unknown) { setMensaje({ tipo: "error", texto: e instanceof Error ? e.message : "Error al guardar" }); }
    finally { setCargando(false); }
  };

  // ── Plantilla seleccionada ──
  const plantilla = PLANTILLAS_DEPLOY.find((p) => p.id === plantillaSel);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-display font-bold">Deploy de Software</h1>
          <p className="text-sm text-ink/60 mt-0.5">Instalar, desinstalar o ejecutar scripts en los endpoints vía el agente de Accusys</p>
        </div>
        <div className="flex gap-2">
          {(["deploy", "historial", ...(perfil?.rol === "administrador" ? ["config" as const] : [])] as Vista[]).map((v) => (
            <button key={v} onClick={() => setVista(v)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${vista === v ? "bg-brand text-white" : "bg-line/10 text-ink/70 hover:bg-line/20"}`}>
              {v === "deploy" ? "Nuevo deploy" : v === "historial" ? "Historial" : "Configuración"}
            </button>
          ))}
        </div>
      </div>

      {/* Mensaje */}
      {mensaje && (
        <div className={`rounded-lg px-4 py-3 text-sm whitespace-pre-line ${mensaje.tipo === "ok" ? "bg-green-50 text-green-800 border border-green-200" : "bg-red-50 text-red-800 border border-red-200"}`}>
          {mensaje.texto}
          <button onClick={() => setMensaje(null)} className="float-right font-bold">×</button>
        </div>
      )}

      {/* ═══ DASHBOARD ═══ */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        {/* Total */}
        <div className="rounded-xl border border-line/15 bg-surface p-4 text-center">
          <p className="text-2xl font-bold text-ink">{stats.total}</p>
          <p className="text-xs text-ink/50 mt-0.5">Total deploys</p>
        </div>
        {/* Completados */}
        <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-center">
          <p className="text-2xl font-bold text-green-700">{stats.completados}</p>
          <p className="text-xs text-green-600 mt-0.5">Completados</p>
        </div>
        {/* Pendientes */}
        <div className="rounded-xl border border-yellow-200 bg-yellow-50 p-4 text-center">
          <p className="text-2xl font-bold text-yellow-700">{stats.pendientes}</p>
          <p className="text-xs text-yellow-600 mt-0.5">Pendientes</p>
        </div>
        {/* Ejecutando */}
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-center">
          <p className="text-2xl font-bold text-blue-700">{stats.ejecutando}</p>
          <p className="text-xs text-blue-600 mt-0.5">Ejecutando</p>
        </div>
        {/* Errores */}
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center">
          <p className="text-2xl font-bold text-red-700">{stats.errores}</p>
          <p className="text-xs text-red-600 mt-0.5">Errores</p>
        </div>
        {/* Tasa de éxito */}
        <div className="rounded-xl border border-line/15 bg-surface p-4 text-center">
          <p className="text-2xl font-bold text-ink">{stats.tasaExito}<span className="text-sm font-normal text-ink/50">%</span></p>
          <p className="text-xs text-ink/50 mt-0.5">Tasa de éxito</p>
        </div>
        {/* Equipos únicos */}
        <div className="rounded-xl border border-line/15 bg-surface p-4 text-center">
          <p className="text-2xl font-bold text-ink">{stats.equiposUnicos}</p>
          <p className="text-xs text-ink/50 mt-0.5">Equipos</p>
        </div>
        {/* Último deploy */}
        <div className="rounded-xl border border-line/15 bg-surface p-4 text-center">
          <p className="text-sm font-bold text-ink">{stats.ultimoDeploy ? tiempoRelativo(stats.ultimoDeploy) : "—"}</p>
          <p className="text-xs text-ink/50 mt-0.5">Último deploy</p>
        </div>
      </div>

      {/* Barra de progreso visual */}
      {stats.total > 0 && (
        <div className="rounded-xl border border-line/15 bg-surface p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-ink/60">Distribución de estados</span>
            <span className="text-xs text-ink/40">{stats.total} deploy(s) totales</span>
          </div>
          <div className="flex h-3 rounded-full overflow-hidden bg-line/10">
            {stats.completados > 0 && (
              <div className="bg-green-500 transition-all" style={{ width: `${(stats.completados / stats.total) * 100}%` }}
                title={`Completados: ${stats.completados}`} />
            )}
            {stats.ejecutando > 0 && (
              <div className="bg-blue-500 transition-all" style={{ width: `${(stats.ejecutando / stats.total) * 100}%` }}
                title={`Ejecutando: ${stats.ejecutando}`} />
            )}
            {stats.pendientes > 0 && (
              <div className="bg-yellow-400 transition-all" style={{ width: `${(stats.pendientes / stats.total) * 100}%` }}
                title={`Pendientes: ${stats.pendientes}`} />
            )}
            {stats.errores > 0 && (
              <div className="bg-red-500 transition-all" style={{ width: `${(stats.errores / stats.total) * 100}%` }}
                title={`Errores: ${stats.errores}`} />
            )}
          </div>
          <div className="flex gap-4 mt-2 flex-wrap">
            <span className="flex items-center gap-1.5 text-[10px] text-ink/50"><span className="w-2 h-2 rounded-full bg-green-500" />Completado</span>
            <span className="flex items-center gap-1.5 text-[10px] text-ink/50"><span className="w-2 h-2 rounded-full bg-blue-500" />Ejecutando</span>
            <span className="flex items-center gap-1.5 text-[10px] text-ink/50"><span className="w-2 h-2 rounded-full bg-yellow-400" />Pendiente</span>
            <span className="flex items-center gap-1.5 text-[10px] text-ink/50"><span className="w-2 h-2 rounded-full bg-red-500" />Error</span>
          </div>
        </div>
      )}

      {/* ═══ NUEVO DEPLOY ═══ */}
      {vista === "deploy" && (
        <div className="grid gap-6 lg:grid-cols-[1fr,1fr]">
          {/* Columna izquierda: plantillas y parámetros */}
          <div className="space-y-4">
            {/* Selector de plantilla */}
            <div className="rounded-xl border border-line/15 bg-surface p-5 space-y-4">
              <h2 className="font-display font-semibold text-lg">Tipo de deploy</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {PLANTILLAS_DEPLOY.map((p) => (
                  <button key={p.id} onClick={() => { setPlantillaSel(p.id); setCamposDeploy({}); }}
                    className={`flex flex-col items-center gap-1.5 rounded-lg border p-3 text-center transition-all ${plantillaSel === p.id ? "border-brand bg-brand/5 shadow-sm" : "border-line/15 hover:border-brand/30 hover:bg-line/5"}`}>
                    <span className="text-2xl">{p.icono}</span>
                    <span className="text-xs font-medium leading-tight">{p.nombre}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Campos de la plantilla seleccionada */}
            {plantilla && (
              <div className="rounded-xl border border-line/15 bg-surface p-5 space-y-4">
                <div>
                  <h2 className="font-display font-semibold text-lg">{plantilla.icono} {plantilla.nombre}</h2>
                  <p className="text-sm text-ink/60 mt-0.5">{plantilla.descripcion}</p>
                </div>
                {plantilla.campos.map((c) => (
                  <div key={c.key}>
                    <label className="block text-sm font-medium mb-1">
                      {c.label} {c.requerido && <span className="text-red-500">*</span>}
                    </label>
                    {c.tipo === "textarea" ? (
                      <textarea value={camposDeploy[c.key] ?? ""} onChange={(e) => setCamposDeploy({ ...camposDeploy, [c.key]: e.target.value })}
                        rows={4} placeholder={c.placeholder}
                        className="w-full rounded-lg border border-line/20 bg-surface px-3 py-2 text-sm font-mono" />
                    ) : (
                      <input value={camposDeploy[c.key] ?? ""} onChange={(e) => setCamposDeploy({ ...camposDeploy, [c.key]: e.target.value })}
                        placeholder={c.placeholder}
                        className="w-full rounded-lg border border-line/20 bg-surface px-3 py-2 text-sm" />
                    )}
                  </div>
                ))}

                {/* Preview del comando */}
                {Object.values(camposDeploy).some((v) => v.trim()) && (
                  <div>
                    <label className="block text-xs font-medium text-ink/50 mb-1">Comando que se ejecutará:</label>
                    <pre className="rounded-lg bg-ink/5 px-3 py-2 text-xs font-mono text-ink/70 overflow-x-auto whitespace-pre-wrap break-all max-h-24 overflow-y-auto">
                      {(() => {
                        const { comando } = plantilla.generarComando(camposDeploy);
                        return config.repo_url ? comando.replace("__REPO_URL__", config.repo_url) : comando;
                      })()}
                    </pre>
                  </div>
                )}
              </div>
            )}

            {/* Botón enviar */}
            <button onClick={enviarDeploy} disabled={cargando || !esAdmin || !plantillaSel || seleccionados.size === 0}
              className="w-full rounded-lg bg-brand text-white font-semibold py-2.5 text-sm hover:bg-brand/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
              {cargando ? "Enviando…" : `Enviar deploy a ${seleccionados.size} equipo(s)`}
            </button>
            {!esAdmin && <p className="text-xs text-amber-600">Solo administradores y editores pueden crear deploys.</p>}
          </div>

          {/* Columna derecha: selección de dispositivos */}
          <div className="rounded-xl border border-line/15 bg-surface p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-lg">Equipos con agente</h2>
              <button onClick={cargarDispositivos} disabled={buscandoEquipos}
                className="rounded-lg bg-line/10 px-3 py-1.5 text-sm font-medium hover:bg-line/20 disabled:opacity-50 transition-colors">
                {buscandoEquipos ? "Cargando…" : "Recargar"}
              </button>
            </div>

            {dispositivos.length > 0 && (
              <>
                <div className="flex gap-2">
                  <input value={filtroEquipo} onChange={(e) => setFiltroEquipo(e.target.value)} placeholder="Filtrar por nombre, IP o SO…"
                    className="flex-1 rounded-lg border border-line/20 bg-surface px-3 py-1.5 text-sm" />
                  <button onClick={seleccionarTodos} className="rounded-lg bg-line/10 px-3 py-1.5 text-xs font-medium hover:bg-line/20 transition-colors whitespace-nowrap">
                    {seleccionados.size === equiposFiltrados.length ? "Deseleccionar" : "Todos"}
                  </button>
                </div>
                <p className="text-xs text-ink/50">{seleccionados.size} de {dispositivos.length} seleccionado(s)</p>
              </>
            )}

            <div className="max-h-[32rem] overflow-y-auto space-y-1">
              {dispositivos.length === 0 && !buscandoEquipos && (
                <p className="text-sm text-ink/50 py-8 text-center">No se encontraron equipos con el agente instalado.</p>
              )}
              {buscandoEquipos && dispositivos.length === 0 && (
                <p className="text-sm text-ink/50 py-8 text-center animate-pulse">Cargando equipos…</p>
              )}
              {equiposFiltrados.map((d) => {
                const mins = d.ultimo_reporte ? Math.floor((Date.now() - new Date(d.ultimo_reporte).getTime()) / 60000) : null;
                const online = mins !== null && mins < 15;
                return (
                  <label key={d.id} className={`flex items-start gap-3 rounded-lg px-3 py-2 cursor-pointer transition-colors ${seleccionados.has(d.id) ? "bg-brand/5 border border-brand/20" : "hover:bg-line/5 border border-transparent"}`}>
                    <input type="checkbox" checked={seleccionados.has(d.id)} onChange={() => toggleDispositivo(d.id)} className="mt-0.5 accent-brand" />
                    <div className="min-w-0 flex-1">
                      <span className="text-sm font-medium block truncate">{d.hostname}</span>
                      <span className="text-xs text-ink/50 block">
                        {[d.ip, d.so_nombre].filter(Boolean).join(" · ")}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
                      <span className="text-[10px] text-ink/40">{tiempoRelativo(d.ultimo_reporte)}</span>
                      <span className={`w-2 h-2 rounded-full ${online ? "bg-green-500" : "bg-gray-300"}`} title={online ? "Online" : "Offline"} />
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ═══ HISTORIAL ═══ */}
      {vista === "historial" && (
        <div className="rounded-xl border border-line/15 bg-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-line/5 border-b border-line/15">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Tarea</th>
                  <th className="px-4 py-2.5 text-left font-medium">Equipo</th>
                  <th className="px-4 py-2.5 text-left font-medium">Estado</th>
                  <th className="px-4 py-2.5 text-left font-medium">Resultado</th>
                  <th className="px-4 py-2.5 text-left font-medium">Creada por</th>
                  <th className="px-4 py-2.5 text-left font-medium">Fecha</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/10">
                {historial.length === 0 && (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-ink/50">No hay deploys registrados.</td></tr>
                )}
                {historial.map((h) => {
                  const est = LABEL_ESTADO[h.estado] ?? { texto: h.estado, clase: "bg-gray-100 text-gray-700" };
                  return (
                    <tr key={h.id} className="hover:bg-line/[0.03]">
                      <td className="px-4 py-2.5">
                        <span className="font-medium">{h.nombre_tarea}</span>
                        {h.comando && <span className="block text-xs text-ink/50 font-mono truncate max-w-[20rem]" title={h.comando}>{h.comando}</span>}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-medium">{h.hostname}</span>
                        {h.ip && <span className="block text-xs text-ink/50">{h.ip}</span>}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${est.clase}`}>{est.texto}</span>
                      </td>
                      <td className="px-4 py-2.5">
                        {h.resultado ? (
                          <span className={`text-xs ${h.estado === "error" ? "text-red-600" : "text-ink/70"} block truncate max-w-[16rem]`} title={h.resultado}>
                            {h.resultado}
                          </span>
                        ) : <span className="text-xs text-ink/40">—</span>}
                      </td>
                      <td className="px-4 py-2.5 text-ink/70">{h.creada_por_nombre ?? "—"}</td>
                      <td className="px-4 py-2.5 text-ink/60 whitespace-nowrap">
                        {new Date(h.creada).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" })}
                        {h.ejecutada && (
                          <span className="block text-[10px] text-ink/40">
                            Ejecutado: {new Date(h.ejecutada).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ═══ CONFIGURACIÓN ═══ */}
      {vista === "config" && perfil?.rol === "administrador" && (
        <div className="rounded-xl border border-line/15 bg-surface p-5 max-w-lg space-y-4">
          <h2 className="font-display font-semibold text-lg">Repositorio de instaladores</h2>
          <p className="text-sm text-ink/60">
            Configurá un repositorio Git para alojar los instaladores. Los equipos descargarán los paquetes desde acá
            al usar la plantilla &quot;Desde repositorio&quot;.
          </p>
          <div>
            <label className="block text-sm font-medium mb-1">Tipo de repositorio</label>
            <select value={cfgRepoTipo} onChange={(e) => setCfgRepoTipo(e.target.value)}
              className="w-full rounded-lg border border-line/20 bg-surface px-3 py-2 text-sm">
              <option value="github">GitHub</option>
              <option value="gitlab">GitLab</option>
              <option value="url_directa">URL directa</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">URL base del repositorio</label>
            <input value={cfgRepoUrl} onChange={(e) => setCfgRepoUrl(e.target.value)}
              placeholder={cfgRepoTipo === "github" ? "https://raw.githubusercontent.com/org/repo/main" : cfgRepoTipo === "gitlab" ? "https://gitlab.com/org/repo/-/raw/main" : "https://mi-servidor.com/instaladores"}
              className="w-full rounded-lg border border-line/20 bg-surface px-3 py-2 text-sm font-mono" />
            <p className="text-xs text-ink/40 mt-1">
              {cfgRepoTipo === "github"
                ? "Formato: https://raw.githubusercontent.com/USUARIO/REPO/BRANCH"
                : cfgRepoTipo === "gitlab"
                  ? "Formato: https://gitlab.com/USUARIO/REPO/-/raw/BRANCH"
                  : "URL base donde están alojados los archivos. Se concatenará con el nombre del archivo."}
            </p>
          </div>
          <button onClick={guardarConfig} disabled={cargando}
            className="rounded-lg bg-brand text-white font-semibold px-5 py-2 text-sm hover:bg-brand/90 disabled:opacity-50 transition-colors">
            {cargando ? "Guardando…" : "Guardar configuración"}
          </button>
          {config.repo_url && (
            <div className="rounded-lg bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800">
              <span className="font-medium">Repositorio configurado:</span> <span className="font-mono text-xs">{config.repo_url}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
