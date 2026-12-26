import { describe, expect, it } from "vitest";
import {
  hojeIso,
  horaLocal,
  parseDataBr,
  retomadaDosCheckins,
  somarDias,
  validarPeriodo,
} from "../../utils/recesso";

describe("datas do recesso", () => {
  it("usa o dia e a hora do fuso do bot, não UTC", () => {
    const instante = new Date("2026-12-22T01:30:00Z");
    expect(hojeIso("America/Recife", instante)).toBe("2026-12-21");
    expect(horaLocal("America/Recife", instante)).toBe(22);
    expect(horaLocal("America/Recife", new Date("2026-12-22T03:00:00Z"))).toBe(0);
  });

  it("aceita DD/MM/AAAA e recusa datas inexistentes", () => {
    expect(parseDataBr(" 1/2/2027 ")).toBe("2027-02-01");
    expect(parseDataBr("31/02/2027")).toBeNull();
    expect(parseDataBr("2027-02-01")).toBeNull();
    expect(parseDataBr("99/99/2027")).toBeNull();
  });

  it("soma dias atravessando o ano", () => {
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("retoma na segunda-feira seguinte à última semana de recesso", () => {
    const base = { id: 1, inicio: "2026-12-21", encerradoEm: null };
    expect(retomadaDosCheckins({ ...base, fim: "2027-01-03" })).toBe("2027-01-04");
    expect(retomadaDosCheckins({ ...base, fim: "2027-01-04" })).toBe("2027-01-11");
  });
});

describe("validarPeriodo", () => {
  const hoje = "2026-12-20";
  it.each([
    ["32/12/2026", "03/01/2027", "data_invalida"],
    ["19/12/2026", "03/01/2027", "inicio_passado"],
    ["21/12/2026", "20/12/2026", "ordem_invertida"],
    ["21/12/2026", "03/01/2028", "muito_longo"],
  ])("recusa %s a %s", (inicio, fim, erro) => {
    expect(validarPeriodo(inicio, fim, hoje)).toEqual({ ok: false, erro });
  });

  it("aceita recesso de um único dia começando hoje", () => {
    expect(validarPeriodo("20/12/2026", "20/12/2026", hoje)).toEqual({
      ok: true,
      inicio: hoje,
      fim: hoje,
    });
  });
});
