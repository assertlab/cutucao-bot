import type { Recesso } from "../repositories";
import { isoWeekMonday, isoWeekOfDate, isoWeekOffset } from "./semana";

export const MAX_DIAS_RECESSO = 180;

/** Data local no fuso informado, em YYYY-MM-DD. */
export function hojeIso(timezone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function horaLocal(timezone: string, now: Date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(now),
  );
}

export function somarDias(dataIso: string, dias: number): string {
  const data = new Date(dataIso);
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
}

/** Converte DD/MM/AAAA em YYYY-MM-DD. Retorna null se a data não existir. */
export function parseDataBr(texto: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto.trim());
  if (!match) return null;
  const [, d = "", m = "", y = ""] = match;
  const iso = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const data = new Date(iso);
  if (Number.isNaN(data.getTime()) || data.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

export function formatarDataIso(dataIso: string): string {
  const [y, m, d] = dataIso.split("-");
  return `${d}/${m}/${y}`;
}

export type ErroPeriodo = "data_invalida" | "inicio_passado" | "ordem_invertida" | "muito_longo";

export function validarPeriodo(
  inicioTexto: string,
  fimTexto: string,
  hoje: string,
): { ok: true; inicio: string; fim: string } | { ok: false; erro: ErroPeriodo } {
  const inicio = parseDataBr(inicioTexto);
  const fim = parseDataBr(fimTexto);
  if (!inicio || !fim) return { ok: false, erro: "data_invalida" };
  if (inicio < hoje) return { ok: false, erro: "inicio_passado" };
  if (fim < inicio) return { ok: false, erro: "ordem_invertida" };
  if (fim >= somarDias(inicio, MAX_DIAS_RECESSO)) return { ok: false, erro: "muito_longo" };
  return { ok: true, inicio, fim };
}

/** Segunda-feira da primeira semana sem nenhum dia do recesso, em YYYY-MM-DD. */
export function retomadaDosCheckins(recesso: Recesso): string {
  const ultima = isoWeekOfDate(new Date(recesso.encerradoEm ?? recesso.fim));
  return isoWeekMonday(isoWeekOffset(ultima, 1)).toISOString().slice(0, 10);
}
