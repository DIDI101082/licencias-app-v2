// ════════════════════════════════════════════════════════════════════════
// Integración con ESET PROTECT Cloud – Automation API (ESET Connect)
// ════════════════════════════════════════════════════════════════════════

/** Regiones soportadas por ESET Connect */
export type EsetRegion = "eu" | "de" | "us" | "jpn" | "ca";

const AUTH_DOMAINS: Record<EsetRegion, string> = {
  eu:  "eu.business-account.iam.eset.systems",
  de:  "de.business-account.iam.eset.systems",
  us:  "us.business-account.iam.eset.systems",
  jpn: "jpn.business-account.iam.eset.systems",
  ca:  "ca.business-account.iam.eset.systems",
};

const AUTO_DOMAINS: Record<EsetRegion, string> = {
  eu:  "eu.automation.eset.systems",
  de:  "de.automation.eset.systems",
  us:  "us.automation.eset.systems",
  jpn: "jpn.automation.eset.systems",
  ca:  "ca.automation.eset.systems",
};

// ── Autenticación ────────────────────────────────────────────────────

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

/** Obtiene un JWT (1 h de vida) usando credenciales de usuario API */
export async function obtenerToken(region: EsetRegion, username: string, password: string): Promise<TokenResponse> {
  const url = `https://${AUTH_DOMAINS[region]}/oauth/token`;
  const body = new URLSearchParams({
    grant_type: "password",
    username,
    password,
  });
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    cache: "no-store",
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`ESET auth error ${res.status}: ${txt}`);
  }
  return res.json();
}

// ── Dispositivos ─────────────────────────────────────────────────────

export interface EsetDevice {
  uuid: string;
  displayName: string;
  originalDisplayName?: string;
  description?: string;
  primaryLocalIpAddress?: string;
  publicIpAddress?: string;
  lastSyncTime?: string;
  operatingSystem?: { displayName?: string };
  functionalityStatus?: string;
}

interface ListDevicesResponse {
  devices: EsetDevice[];
  nextPageToken?: string;
}

/** Lista dispositivos administrados en ESET PROTECT */
export async function listarDispositivos(
  region: EsetRegion,
  token: string,
  opciones?: { pageSize?: number; pageToken?: string; displayNames?: string[] }
): Promise<ListDevicesResponse> {
  const params = new URLSearchParams();
  if (opciones?.pageSize) params.set("pageSize", String(opciones.pageSize));
  if (opciones?.pageToken) params.set("pageToken", opciones.pageToken);
  opciones?.displayNames?.forEach((n) => params.append("displayNames", n));

  const url = `https://${AUTO_DOMAINS[region]}/v1/devices?${params}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`ESET devices error ${res.status}: ${txt}`);
  }
  return res.json();
}

// ── Tareas ───────────────────────────────────────────────────────────

/** Tipos de tarea soportados (los que tiene la API de Automation) */
export const TIPOS_TAREA = {
  RunCommand:              { label: "Ejecutar comando",              conParametros: true },
  OnDemandScan:            { label: "Análisis bajo demanda",         conParametros: true },
  ShutdownComputer:        { label: "Apagar equipo",                 conParametros: true },
  SystemUpdate:            { label: "Actualización del sistema",     conParametros: true },
  StartNetworkIsolation:   { label: "Aislar de la red",              conParametros: false },
  EndNetworkIsolation:     { label: "Terminar aislamiento de red",   conParametros: false },
  ThirdPartyAVRemove:      { label: "Desinstalar AV de terceros",    conParametros: false },
  StopManaging:            { label: "Dejar de administrar",          conParametros: false },
  LogOffComputerUser:      { label: "Cerrar sesión del usuario",     conParametros: false },
  KillProcessByPid:        { label: "Matar proceso por PID",         conParametros: true },
} as const;

export type TipoTarea = keyof typeof TIPOS_TAREA;

/** Construye el body para POST /v1/device_tasks */
export function buildTaskBody(opts: {
  tipo: TipoTarea;
  nombre: string;
  descripcion?: string;
  dispositivos: string[];
  grupos?: string[];
  expireMinutos?: number;
  // RunCommand
  commandLine?: string;
  currentDirectory?: string;
  // OnDemandScan
  scanProfile?: string;
  cleaningEnabled?: boolean;
  // ShutdownComputer
  restart?: boolean;
  // SystemUpdate
  acceptEula?: boolean;
  installOptionalUpdates?: boolean;
  allowReboot?: boolean;
  // KillProcessByPid
  pid?: number;
  executableHashSha1?: string;
  executableHashSha256?: string;
}) {
  // Expire time: por defecto 24 h
  const expire = new Date(Date.now() + (opts.expireMinutos ?? 1440) * 60_000).toISOString();

  let params: Record<string, unknown> | undefined;

  switch (opts.tipo) {
    case "RunCommand":
      params = {
        "@type": "type.googleapis.com/Era.Common.DataDefinition.Task.OS.RunCommand",
        commandLine: opts.commandLine ?? "",
        currentDirectory: opts.currentDirectory ?? "",
      };
      break;
    case "OnDemandScan":
      params = {
        "@type": "type.googleapis.com/Era.Common.DataDefinition.Task.ESS.OnDemandScan",
        scanProfile: opts.scanProfile ?? "InDepth",
        customProfileName: "",
        scanTargets: ["eset://AllTargets"],
        cleaningEnabled: opts.cleaningEnabled ?? false,
        shutdownEnabled: false,
        shutdownLocked: false,
        powerActions: { cancelAction: false, postpone: "OneHour" },
      };
      break;
    case "ShutdownComputer":
      params = {
        "@type": "type.googleapis.com/Era.Common.DataDefinition.Task.OS.ShutdownComputer",
        restart: opts.restart ?? false,
        actions: { cancelAction: false, postpone: "OneHour" },
      };
      break;
    case "SystemUpdate":
      params = {
        "@type": "type.googleapis.com/Era.Common.DataDefinition.Task.OS.SystemUpdate",
        acceptEula: opts.acceptEula ?? true,
        installOptionalUpdates: opts.installOptionalUpdates ?? false,
        allowReboot: opts.allowReboot ?? false,
        rebootActions: { cancelAction: false, postpone: "OneHour" },
      };
      break;
    case "KillProcessByPid":
      params = {
        "@type": "type.googleapis.com/eset.dotnod.os_integration.v1.KillProcessByPidRequest",
        pid: opts.pid ?? 0,
        ...(opts.executableHashSha1 && { executableHashSha1: opts.executableHashSha1 }),
        ...(opts.executableHashSha256 && { executableHashSha2_256: opts.executableHashSha256 }),
      };
      break;
    // Los demás no necesitan params
  }

  return {
    task: {
      displayName: opts.nombre,
      description: opts.descripcion ?? "",
      targets: {
        devicesUuids: opts.dispositivos,
        ...(opts.grupos?.length && { deviceGroupsUuids: opts.grupos }),
      },
      triggers: [{ manual: { expireTime: expire } }],
      action: {
        name: opts.tipo,
        ...(params && { params }),
      },
    },
  };
}

/** Crea y ejecuta una tarea en ESET PROTECT */
export async function crearTarea(region: EsetRegion, token: string, body: ReturnType<typeof buildTaskBody>) {
  const url = `https://${AUTO_DOMAINS[region]}/v1/device_tasks`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`ESET create task error ${res.status}: ${txt}`);
  }
  return res.json();
}
