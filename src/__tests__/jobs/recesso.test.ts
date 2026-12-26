import {
  ChannelType,
  type ChatInputCommandInteraction,
  type Client,
  Collection,
  DiscordAPIError,
} from "discord.js";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../database", async () => {
  const { default: Database } = await import("better-sqlite3");
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  return { db };
});

import { recessoCommand } from "../../commands/recesso";
import { statusCommand } from "../../commands/status";
import { config } from "../../config";
import { db } from "../../database";
import { enviarAvisosRecesso, jobAvisosRecesso } from "../../jobs/avisosRecesso";
import { jobCobranca } from "../../jobs/cobranca";
import { jobLembrete } from "../../jobs/lembrete";
import { jobResumo } from "../../jobs/resumo";
import { recessoRepo } from "../../repositories";

const enviarDm = vi.fn();
let envios: Array<{ canal: string; content: string }>;
let recusar: Set<string>;

function criarClient(total: number): Client<true> {
  const parent = { type: ChannelType.GuildCategory, name: "Orientações" };
  const canais = Array.from({ length: total }, (_, i) => {
    const id = String(i + 1).padStart(3, "0");
    return {
      id,
      name: `msc-aluno-${id}`,
      type: ChannelType.GuildText,
      parent,
      client: { user: { id: "bot" } },
      permissionOverwrites: { cache: new Map() },
      send: async ({ content }: { content: string }) => {
        if (recusar.has(id)) {
          throw new DiscordAPIError({ code: 50001, message: "Missing Access" }, 50001, 403, "POST", "x", {});
        }
        envios.push({ canal: id, content });
      },
    };
  });
  const guild = { channels: { cache: new Collection(canais.map((c) => [c.id, c])) } };
  return {
    guilds: { cache: new Map([[config.guildId, guild]]) },
    users: { fetch: async () => ({ send: enviarDm }) },
  } as unknown as Client<true>;
}

/** Executa com os intervalos de rate limit adiantados. */
async function rodar<T>(acao: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return acao;
}

async function comando(
  client: Client<true>,
  sub: string,
  opcoes: Record<string, string | number> = {},
): Promise<string> {
  const editReply = vi.fn();
  const interaction = {
    client,
    user: { id: config.orientadorId },
    options: {
      getSubcommand: () => sub,
      getString: (nome: string) => opcoes[nome] ?? null,
      getInteger: (nome: string) => opcoes[nome] ?? null,
    },
    deferReply: vi.fn(),
    editReply,
  } as unknown as ChatInputCommandInteraction;
  await rodar(recessoCommand.execute(interaction));
  return editReply.mock.calls[0]?.[0] as string;
}

const em = (iso: string) => vi.setSystemTime(new Date(`${iso}-03:00`));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  db.exec("DELETE FROM recessos; DELETE FROM checkins;");
  envios = [];
  recusar = new Set();
  enviarDm.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("avisos de recesso", () => {
  it("avisa início e fim uma única vez por canal", async () => {
    const client = criarClient(3);
    recessoRepo.criar("2026-12-21", "2027-01-03");

    em("2026-12-20T10:00:00");
    await rodar(jobAvisosRecesso(client));
    expect(envios).toHaveLength(0);

    em("2026-12-21T08:00:00");
    await rodar(jobAvisosRecesso(client));
    await rodar(jobAvisosRecesso(client));
    expect(envios).toHaveLength(3);
    expect(envios[0]?.content).toContain("21/12/2026");
    expect(envios[0]?.content).toContain("04/01/2027");

    em("2027-01-04T08:00:00");
    await rodar(jobAvisosRecesso(client));
    await rodar(jobAvisosRecesso(client));
    expect(envios).toHaveLength(6);
    expect(envios[5]?.content).toContain("recesso acabou");
    expect(envios.map((e) => e.content).join()).not.toContain("{{");
  });

  it("não envia de madrugada", async () => {
    recessoRepo.criar("2026-12-21", "2027-01-03");
    em("2026-12-21T00:10:00");
    await rodar(jobAvisosRecesso(criarClient(1)));
    expect(envios).toHaveLength(0);
  });

  it("com mais de 20 canais, o ciclo seguinte completa os que faltaram", async () => {
    const client = criarClient(25);
    recessoRepo.criar("2026-12-21", "2027-01-03");
    em("2026-12-21T09:00:00");
    expect(await rodar(enviarAvisosRecesso(client))).toEqual({ enviados: 20, pendentes: 5 });
    expect(await rodar(enviarAvisosRecesso(client))).toEqual({ enviados: 5, pendentes: 0 });
    expect(new Set(envios.map((e) => e.canal)).size).toBe(25);
  });

  it("execuções simultâneas não duplicam avisos", async () => {
    const client = criarClient(3);
    recessoRepo.criar("2026-12-21", "2027-01-03");
    em("2026-12-21T09:00:00");
    await rodar(Promise.all([enviarAvisosRecesso(client), enviarAvisosRecesso(client)]));
    expect(envios).toHaveLength(3);
  });

  it("desiste de um canal sem permissão após 5 tentativas", async () => {
    const client = criarClient(2);
    recusar.add("001");
    recessoRepo.criar("2026-12-21", "2027-01-03");
    em("2026-12-21T09:00:00");
    for (let i = 0; i < 5; i++) {
      expect((await rodar(enviarAvisosRecesso(client))).pendentes).toBe(1);
    }
    expect((await rodar(enviarAvisosRecesso(client))).pendentes).toBe(0);
    expect(envios.map((e) => e.canal)).toEqual(["002"]);
  });
});

describe("jobs durante o recesso", () => {
  it("lembrete, cobrança e resumo não enviam nada na semana de recesso", async () => {
    const client = criarClient(2);
    recessoRepo.criar("2026-12-21", "2026-12-24");
    em("2026-12-25T18:00:00");
    await rodar(jobLembrete(client));
    await rodar(jobCobranca(client));
    await rodar(jobResumo(client));
    expect(envios).toHaveLength(0);
    expect(enviarDm).not.toHaveBeenCalled();
  });

  it("voltam a funcionar na semana seguinte", async () => {
    const client = criarClient(2);
    recessoRepo.criar("2026-12-21", "2026-12-24");
    em("2026-12-28T09:00:00");
    await rodar(jobLembrete(client));
    expect(envios).toHaveLength(2);
    await rodar(jobResumo(client));
    expect(enviarDm).toHaveBeenCalledOnce();
  });

  it("/status mostra o recesso em vez de pendências", async () => {
    recessoRepo.criar("2026-12-21", "2026-12-24");
    em("2026-12-22T10:00:00");
    const reply = vi.fn();
    await statusCommand.execute({ reply } as unknown as ChatInputCommandInteraction);
    const { content } = reply.mock.calls[0]?.[0] as { content: string };
    expect(content).toContain("Semana de recesso");
    expect(content).not.toContain("❌");
  });
});

describe("/recesso", () => {
  it("é restrito ao orientador e tem os quatro subcomandos", () => {
    expect(recessoCommand.orientadorOnly).toBe(true);
    const { options } = recessoCommand.data.toJSON();
    expect(options?.map((o) => o.name)).toEqual(["iniciar", "status", "encerrar", "cancelar"]);
  });

  it("iniciar hoje avisa os canais na hora; encerrar avisa o fim", async () => {
    const client = criarClient(2);
    em("2026-12-26T09:00:00");
    const inicio = await comando(client, "iniciar", { inicio: "26/12/2026", fim: "10/01/2027" });
    expect(inicio).toContain("iniciado");
    expect(inicio).toContain("Avisos enviados: **2**");
    expect(await comando(client, "status")).toContain("Em recesso");

    const fim = await comando(client, "encerrar");
    expect(fim).toContain("28/12/2026");
    expect(envios).toHaveLength(4);
    expect(await comando(client, "encerrar")).toContain("Não há recesso em andamento");
  });

  it("agenda sem avisar, recusa sobreposição e cancela", async () => {
    const client = criarClient(2);
    em("2026-12-10T09:00:00");
    const periodo = { inicio: "21/12/2026", fim: "03/01/2027" };
    expect(await comando(client, "iniciar", periodo)).toContain("agendado");
    expect(await comando(client, "iniciar", periodo)).toContain("coincide");
    expect(await comando(client, "cancelar")).toContain("cancelado");
    expect(await comando(client, "status")).toContain("Nenhum recesso");
    expect(envios).toHaveLength(0);
  });

  it("cancelar pede o número quando há mais de um agendado", async () => {
    const client = criarClient(1);
    em("2026-12-10T09:00:00");
    await comando(client, "iniciar", { inicio: "21/12/2026", fim: "03/01/2027" });
    await comando(client, "iniciar", { inicio: "01/02/2027", fim: "05/02/2027" });
    expect(await comando(client, "cancelar")).toContain("mais de um");
    expect(await comando(client, "cancelar", { id: 9999 })).toContain("Não encontrei");
    expect(recessoRepo.listarAgendados("2026-12-10")).toHaveLength(2);
  });

  it.each([
    ["31/02/2027", "01/03/2027", "Data inválida"],
    ["01/12/2026", "20/12/2026", "já passou"],
    ["21/12/2026", "20/12/2026", "antes do início"],
    ["21/12/2026", "03/01/2028", "180 dias"],
  ])("recusa %s a %s", async (inicio, fim, trecho) => {
    em("2026-12-10T09:00:00");
    expect(await comando(criarClient(1), "iniciar", { inicio, fim })).toContain(trecho);
  });
});
