import { Client, DiscordAPIError } from "discord.js";
import { config } from "../config";
import { mensagens } from "../mensagens";
import { recessoRepo, type Recesso, type TipoAviso } from "../repositories";
import { listarCanaisOrientacao, type CanalOrientacao } from "../utils/canais";
import { log, maskChannelName } from "../utils/log";
import { forEachComRateLimit } from "../utils/rateLimit";
import {
  formatarDataIso,
  hojeIso,
  horaLocal,
  retomadaDosCheckins,
  somarDias,
} from "../utils/recesso";

/** Avisos automáticos só saem entre 08:00 e 20:59, no fuso do bot. */
const HORA_INICIAL = 8;
const HORA_FINAL = 20;
const MAX_TENTATIVAS = 5;
/** Depois desse prazo o aviso de fim perde o sentido e os registros de envio são apagados. */
const DIAS_PARA_AVISAR_FIM = 7;

export interface ResultadoAvisos {
  enviados: number;
  pendentes: number;
}

interface Envio {
  recesso: Recesso;
  tipo: TipoAviso;
  canal: CanalOrientacao["canal"];
}

export function mensagemAvisoRecesso(recesso: Recesso, tipo: TipoAviso): string {
  return mensagens.get(tipo === "inicio" ? "recesso_inicio" : "recesso_fim", {
    inicio: formatarDataIso(recesso.inicio),
    fim: formatarDataIso(recesso.fim),
    retomada: formatarDataIso(retomadaDosCheckins(recesso)),
  });
}

function montarPendentes(canais: CanalOrientacao[], hoje: string): Envio[] {
  const envios: Envio[] = [];
  const adicionar = (recesso: Recesso, tipo: TipoAviso, alvos: CanalOrientacao[]): void => {
    const avisados = recessoRepo.canaisAvisados(recesso.id, tipo);
    const desistidos = recessoRepo.canaisDesistidos(recesso.id, tipo, MAX_TENTATIVAS);
    for (const { canal } of alvos) {
      if (avisados.has(canal.id) || desistidos.has(canal.id)) continue;
      envios.push({ recesso, tipo, canal });
    }
  };

  const desde = somarDias(hoje, -DIAS_PARA_AVISAR_FIM);
  for (const recesso of recessoRepo.listarFinalizadosDesde(desde, hoje)) {
    // Quem não soube do início não precisa ser avisado do fim.
    const avisadosDoInicio = recessoRepo.canaisAvisados(recesso.id, "inicio");
    adicionar(recesso, "fim", canais.filter(({ canal }) => avisadosDoInicio.has(canal.id)));
  }

  const ativo = recessoRepo.buscarAtivo(hoje);
  if (ativo) adicionar(ativo, "inicio", canais);
  return envios;
}

async function executar(client: Client<true>): Promise<ResultadoAvisos> {
  const guild = client.guilds.cache.get(config.guildId);
  if (!guild) {
    log.error("Guild configurado não encontrado ao enviar avisos de recesso.");
    return { enviados: 0, pendentes: 0 };
  }

  const hoje = hojeIso(config.timezone);
  recessoRepo.removerAvisosAntigos(somarDias(hoje, -DIAS_PARA_AVISAR_FIM));

  const envios = montarPendentes(listarCanaisOrientacao(guild), hoje);
  if (envios.length === 0) return { enviados: 0, pendentes: 0 };

  const enviados = await forEachComRateLimit(
    envios,
    {
      limite: config.limites.mensagensPorCiclo,
      cooldownMs: config.limites.cooldownMs,
      rotulo: "avisos de recesso",
    },
    async ({ recesso, tipo, canal }) => {
      try {
        await canal.send({
          content: mensagemAvisoRecesso(recesso, tipo),
          allowedMentions: { parse: [] },
        });
      } catch (err) {
        // Só recusas do Discord (ex.: sem permissão) contam como tentativa;
        // quedas de rede são repetidas até o envio dar certo.
        if (err instanceof DiscordAPIError && err.status < 500) {
          recessoRepo.registrarFalhaAviso(recesso.id, tipo, canal.id);
        }
        throw err;
      }
      recessoRepo.registrarAviso(recesso.id, tipo, canal.id);
      log.info(`Aviso de ${tipo} de recesso enviado em ${maskChannelName(canal.name)}.`);
    },
  );

  log.info(`Avisos de recesso enviados: ${enviados}/${envios.length}.`);
  return { enviados, pendentes: envios.length - enviados };
}

let fila: Promise<unknown> = Promise.resolve();

/** Envia os avisos pendentes agora. Execuções simultâneas são enfileiradas para não duplicar. */
export function enviarAvisosRecesso(client: Client<true>): Promise<ResultadoAvisos> {
  const execucao = fila.then(() => executar(client));
  fila = execucao.catch(() => undefined);
  return execucao;
}

/** Verificação periódica: respeita o horário comercial estendido. */
export async function jobAvisosRecesso(client: Client<true>): Promise<void> {
  const hora = horaLocal(config.timezone);
  if (hora < HORA_INICIAL || hora > HORA_FINAL) return;
  await enviarAvisosRecesso(client);
}
