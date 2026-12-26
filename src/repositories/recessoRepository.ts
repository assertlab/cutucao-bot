import Database from "better-sqlite3";
import { isoWeekOfDate, isoWeekOffset } from "../utils/semana";

/** Datas no formato YYYY-MM-DD, no fuso do bot. `fim` é o último dia do recesso. */
export interface Recesso {
  id: number;
  inicio: string;
  fim: string;
  encerradoEm: string | null;
}

export type TipoAviso = "inicio" | "fim";

export interface IRecessoRepository {
  criar(inicio: string, fim: string): Recesso;
  buscarAtivo(hoje: string): Recesso | null;
  listarAgendados(hoje: string): Recesso[];
  buscarSobreposto(inicio: string, fim: string): Recesso | null;
  encerrar(id: number, hoje: string): void;
  cancelar(id: number, hoje: string): boolean;
  semanasIsentas(hoje: string): ReadonlySet<string>;
  listarFinalizadosDesde(desde: string, hoje: string): Recesso[];
  canaisAvisados(recessoId: number, tipo: TipoAviso): ReadonlySet<string>;
  canaisDesistidos(recessoId: number, tipo: TipoAviso, maxTentativas: number): ReadonlySet<string>;
  registrarAviso(recessoId: number, tipo: TipoAviso, canalId: string): void;
  registrarFalhaAviso(recessoId: number, tipo: TipoAviso, canalId: string): void;
  removerAvisosAntigos(antesDe: string): number;
}

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS recessos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inicio TEXT NOT NULL,
    fim TEXT NOT NULL,
    encerradoEm TEXT,
    CHECK (inicio <= fim)
  );
  CREATE TABLE IF NOT EXISTS recesso_avisos (
    recessoId INTEGER NOT NULL REFERENCES recessos(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('inicio', 'fim')),
    canalId TEXT NOT NULL,
    enviado INTEGER NOT NULL DEFAULT 0 CHECK (enviado IN (0, 1)),
    tentativas INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (recessoId, tipo, canalId)
  );
`;

export class SQLiteRecessoRepository implements IRecessoRepository {
  private readonly stmts: Record<
    | "inserir"
    | "ativo"
    | "agendados"
    | "sobreposto"
    | "encerrar"
    | "cancelar"
    | "iniciados"
    | "finalizados"
    | "avisados"
    | "desistidos"
    | "registrarAviso"
    | "registrarFalha"
    | "removerAvisos",
    Database.Statement
  >;

  constructor(db: Database.Database) {
    db.exec(SCHEMA_SQL);
    this.stmts = {
      inserir: db.prepare(`INSERT INTO recessos (inicio, fim) VALUES (?, ?)`),
      ativo: db.prepare(`
        SELECT id, inicio, fim, encerradoEm FROM recessos
        WHERE inicio <= @hoje AND fim >= @hoje AND encerradoEm IS NULL
        ORDER BY inicio LIMIT 1
      `),
      agendados: db.prepare(`
        SELECT id, inicio, fim, encerradoEm FROM recessos
        WHERE inicio > ? AND encerradoEm IS NULL
        ORDER BY inicio
      `),
      sobreposto: db.prepare(`
        SELECT id, inicio, fim, encerradoEm FROM recessos
        WHERE inicio <= @fim AND fim >= @inicio AND encerradoEm IS NULL
        ORDER BY inicio LIMIT 1
      `),
      encerrar: db.prepare(`
        UPDATE recessos SET encerradoEm = @hoje
        WHERE id = @id AND inicio <= @hoje AND encerradoEm IS NULL
      `),
      cancelar: db.prepare(`DELETE FROM recessos WHERE id = ? AND inicio > ?`),
      iniciados: db.prepare(`
        SELECT id, inicio, fim, encerradoEm FROM recessos WHERE inicio <= ?
      `),
      finalizados: db.prepare(`
        SELECT id, inicio, fim, encerradoEm FROM recessos
        WHERE COALESCE(encerradoEm, fim) >= @desde
          AND (encerradoEm IS NOT NULL OR fim < @hoje)
        ORDER BY inicio, id
      `),
      avisados: db.prepare(`
        SELECT canalId FROM recesso_avisos
        WHERE recessoId = ? AND tipo = ? AND enviado = 1
      `),
      desistidos: db.prepare(`
        SELECT canalId FROM recesso_avisos
        WHERE recessoId = ? AND tipo = ? AND enviado = 0 AND tentativas >= ?
      `),
      registrarAviso: db.prepare(`
        INSERT INTO recesso_avisos (recessoId, tipo, canalId, enviado)
        VALUES (?, ?, ?, 1)
        ON CONFLICT(recessoId, tipo, canalId) DO UPDATE SET enviado = 1
      `),
      registrarFalha: db.prepare(`
        INSERT INTO recesso_avisos (recessoId, tipo, canalId, tentativas)
        VALUES (?, ?, ?, 1)
        ON CONFLICT(recessoId, tipo, canalId) DO UPDATE SET tentativas = tentativas + 1
      `),
      removerAvisos: db.prepare(`
        DELETE FROM recesso_avisos WHERE recessoId IN (
          SELECT id FROM recessos WHERE COALESCE(encerradoEm, fim) < ?
        )
      `),
    };
  }

  criar(inicio: string, fim: string): Recesso {
    const { lastInsertRowid } = this.stmts.inserir.run(inicio, fim);
    return { id: Number(lastInsertRowid), inicio, fim, encerradoEm: null };
  }

  buscarAtivo(hoje: string): Recesso | null {
    return (this.stmts.ativo.get({ hoje }) as Recesso | undefined) ?? null;
  }

  listarAgendados(hoje: string): Recesso[] {
    return this.stmts.agendados.all(hoje) as Recesso[];
  }

  buscarSobreposto(inicio: string, fim: string): Recesso | null {
    return (this.stmts.sobreposto.get({ inicio, fim }) as Recesso | undefined) ?? null;
  }

  encerrar(id: number, hoje: string): void {
    this.stmts.encerrar.run({ id, hoje });
  }

  /** Só remove recessos que ainda não começaram. */
  cancelar(id: number, hoje: string): boolean {
    return this.stmts.cancelar.run(id, hoje).changes > 0;
  }

  /**
   * Semanas ISO com pelo menos um dia de recesso. Recessos futuros só contam a
   * partir do dia em que começam, para não suspender lembretes antes da hora.
   */
  semanasIsentas(hoje: string): ReadonlySet<string> {
    const semanas = new Set<string>();
    for (const recesso of this.stmts.iniciados.all(hoje) as Recesso[]) {
      const ultima = isoWeekOfDate(new Date(recesso.encerradoEm ?? recesso.fim));
      let cursor = isoWeekOfDate(new Date(recesso.inicio));
      while (cursor <= ultima) {
        semanas.add(cursor);
        cursor = isoWeekOffset(cursor, 1);
      }
    }
    return semanas;
  }

  listarFinalizadosDesde(desde: string, hoje: string): Recesso[] {
    return this.stmts.finalizados.all({ desde, hoje }) as Recesso[];
  }

  canaisAvisados(recessoId: number, tipo: TipoAviso): ReadonlySet<string> {
    const rows = this.stmts.avisados.all(recessoId, tipo) as Array<{ canalId: string }>;
    return new Set(rows.map((r) => r.canalId));
  }

  canaisDesistidos(
    recessoId: number,
    tipo: TipoAviso,
    maxTentativas: number,
  ): ReadonlySet<string> {
    const rows = this.stmts.desistidos.all(recessoId, tipo, maxTentativas) as Array<{
      canalId: string;
    }>;
    return new Set(rows.map((r) => r.canalId));
  }

  registrarAviso(recessoId: number, tipo: TipoAviso, canalId: string): void {
    this.stmts.registrarAviso.run(recessoId, tipo, canalId);
  }

  registrarFalhaAviso(recessoId: number, tipo: TipoAviso, canalId: string): void {
    this.stmts.registrarFalha.run(recessoId, tipo, canalId);
  }

  removerAvisosAntigos(antesDe: string): number {
    return this.stmts.removerAvisos.run(antesDe).changes;
  }
}
