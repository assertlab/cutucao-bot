import { Client } from "discord.js";
import cron, { ScheduledTask } from "node-cron";
import { appConfig } from "../config/appConfig";
import { config } from "../config";
import { log } from "../utils/log";
import { jobAvisosRecesso } from "./avisosRecesso";
import { jobCobranca } from "./cobranca";
import { jobLembrete } from "./lembrete";
import { jobResumo } from "./resumo";

const CRON_AVISOS_RECESSO = "*/10 * * * *";

const tasks: ScheduledTask[] = [];

function agendar(
  rotulo: string,
  expressao: string,
  acao: () => Promise<void>,
  silencioso = false,
): void {
  if (!cron.validate(expressao)) {
    throw new Error(`Cron expression inválida para ${rotulo}: "${expressao}".`);
  }
  const task = cron.schedule(
    expressao,
    async () => {
      if (!silencioso) log.info(`Disparando job: ${rotulo}.`);
      try {
        await acao();
      } catch (err) {
        log.error(`Falha no job ${rotulo}.`, err);
      }
    },
    { timezone: config.timezone },
  );
  tasks.push(task);
  log.info(`Job "${rotulo}" agendado (${expressao}, ${config.timezone}).`);
}

export function iniciarAgendador(client: Client<true>): void {
  agendar("lembrete", appConfig.horarios.lembrete, () => jobLembrete(client));
  agendar("cobranca", appConfig.horarios.cobranca, () => jobCobranca(client));
  agendar("resumo", appConfig.horarios.resumo, () => jobResumo(client));
  agendar("avisos-recesso", CRON_AVISOS_RECESSO, () => jobAvisosRecesso(client), true);
  // Recupera avisos que deveriam ter saído enquanto o bot estava fora do ar.
  void jobAvisosRecesso(client).catch((err) => {
    log.error("Falha ao verificar avisos de recesso na inicialização.", err);
  });
}

export function pararAgendador(): void {
  for (const task of tasks) task.stop();
  tasks.length = 0;
}
