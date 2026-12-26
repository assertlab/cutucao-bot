import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SQLiteCheckinRepository } from "../../repositories/checkinRepository";
import { SQLiteRecessoRepository } from "../../repositories/recessoRepository";

let db: Database.Database;
let repo: SQLiteRecessoRepository;

beforeEach(() => {
  db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  repo = new SQLiteRecessoRepository(db);
});

afterEach(() => {
  db.close();
});

describe("período ativo e agendados", () => {
  it("considera ativo do primeiro ao último dia, inclusive", () => {
    const { id } = repo.criar("2026-12-21", "2027-01-03");
    expect(repo.buscarAtivo("2026-12-20")).toBeNull();
    expect(repo.buscarAtivo("2026-12-21")?.id).toBe(id);
    expect(repo.buscarAtivo("2027-01-03")?.id).toBe(id);
    expect(repo.buscarAtivo("2027-01-04")).toBeNull();
  });

  it("lista só os recessos futuros como agendados", () => {
    repo.criar("2026-07-01", "2026-07-10");
    const futuro = repo.criar("2026-12-21", "2027-01-03");
    expect(repo.listarAgendados("2026-07-05").map((r) => r.id)).toEqual([futuro.id]);
  });

  it("detecta sobreposição, mas aceita períodos vizinhos", () => {
    repo.criar("2026-12-21", "2026-12-31");
    expect(repo.buscarSobreposto("2026-12-31", "2027-01-05")).not.toBeNull();
    expect(repo.buscarSobreposto("2027-01-01", "2027-01-05")).toBeNull();
  });

  it("encerrar antecipa o fim e libera um novo recesso no mesmo dia", () => {
    const { id } = repo.criar("2026-12-21", "2027-01-03");
    repo.encerrar(id, "2026-12-23");
    expect(repo.buscarAtivo("2026-12-23")).toBeNull();
    expect(repo.buscarSobreposto("2026-12-23", "2026-12-30")).toBeNull();
  });

  it("cancelar só remove recessos que ainda não começaram", () => {
    const { id } = repo.criar("2026-12-21", "2027-01-03");
    expect(repo.cancelar(id, "2026-12-21")).toBe(false);
    expect(repo.cancelar(id, "2026-12-20")).toBe(true);
    expect(repo.listarAgendados("2026-12-01")).toEqual([]);
  });
});

describe("semanasIsentas", () => {
  it("inclui toda semana com algum dia de recesso, na virada do ano", () => {
    repo.criar("2026-12-23", "2027-01-04");
    expect([...repo.semanasIsentas("2026-12-23")]).toEqual([
      "2026-W52",
      "2026-W53",
      "2027-W01",
    ]);
  });

  it("não isenta a semana antes de o recesso começar", () => {
    repo.criar("2026-12-23", "2027-01-04");
    expect(repo.semanasIsentas("2026-12-21").size).toBe(0);
  });

  it("para na semana do encerramento antecipado", () => {
    const { id } = repo.criar("2026-12-21", "2027-01-10");
    repo.encerrar(id, "2026-12-22");
    expect([...repo.semanasIsentas("2026-12-30")]).toEqual(["2026-W52"]);
  });
});

describe("contagem de inatividade com recesso", () => {
  const canal = { canalId: "1", nomeCanal: "msc-alana", nivel: "msc" };

  it("continua de onde parou, sem contar nem zerar", () => {
    const checkins = new SQLiteCheckinRepository(db);
    for (const semana of ["2026-W50", "2026-W51", "2026-W52", "2027-W01"]) {
      checkins.registrarLembrete({ ...canal, semana });
    }
    const isentas = new Set(["2026-W52", "2026-W53"]);
    expect(checkins.semanasConsecutivasSemCheckin("1", "2027-W01", isentas)).toBe(3);
    expect(checkins.semanasConsecutivasSemCheckin("1", "2027-W01")).toBe(1);
  });

  it("check-in espontâneo no recesso zera a contagem", () => {
    const checkins = new SQLiteCheckinRepository(db);
    checkins.registrarLembrete({ ...canal, semana: "2026-W51" });
    checkins.registrarCheckin({ ...canal, semana: "2026-W52", dataCheckin: new Date() });
    checkins.registrarLembrete({ ...canal, semana: "2026-W53" });
    expect(
      checkins.semanasConsecutivasSemCheckin("1", "2026-W53", new Set(["2026-W52"])),
    ).toBe(1);
  });
});
