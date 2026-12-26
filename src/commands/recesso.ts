import {
  ChatInputCommandInteraction,
  Client,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import { config } from "../config";
import { enviarAvisosRecesso, type ResultadoAvisos } from "../jobs/avisosRecesso";
import { mensagens } from "../mensagens";
import { recessoRepo, type Recesso } from "../repositories";
import { log, maskId } from "../utils/log";
import {
  formatarDataIso,
  hojeIso,
  MAX_DIAS_RECESSO,
  retomadaDosCheckins,
  validarPeriodo,
} from "../utils/recesso";
import { SlashCommand } from "./types";

function placeholders(recesso: Recesso): Record<string, string> {
  return {
    id: String(recesso.id),
    inicio: formatarDataIso(recesso.inicio),
    fim: formatarDataIso(recesso.fim),
    retomada: formatarDataIso(retomadaDosCheckins(recesso)),
  };
}

function textoAvisos(resultado: ResultadoAvisos): string {
  const base = mensagens.get("cmd_recesso_avisos_enviados", {
    enviados: String(resultado.enviados),
  });
  if (resultado.pendentes === 0) return base;
  const pendentes = mensagens.get("cmd_recesso_avisos_pendentes", {
    pendentes: String(resultado.pendentes),
  });
  return `${base}\n${pendentes}`;
}

async function iniciar(interaction: ChatInputCommandInteraction, hoje: string): Promise<string> {
  const periodo = validarPeriodo(
    interaction.options.getString("inicio", true),
    interaction.options.getString("fim", true),
    hoje,
  );
  if (!periodo.ok) {
    return mensagens.get(`cmd_recesso_erro_${periodo.erro}`, { max: String(MAX_DIAS_RECESSO) });
  }

  const conflito = recessoRepo.buscarSobreposto(periodo.inicio, periodo.fim);
  if (conflito) return mensagens.get("cmd_recesso_erro_sobreposto", placeholders(conflito));

  const recesso = recessoRepo.criar(periodo.inicio, periodo.fim);
  if (recesso.inicio > hoje) {
    return mensagens.get("cmd_recesso_agendado", placeholders(recesso));
  }
  const avisos = await enviarAvisosRecesso(interaction.client as Client<true>);
  return `${mensagens.get("cmd_recesso_iniciado", placeholders(recesso))}\n${textoAvisos(avisos)}`;
}

function status(hoje: string): string {
  const ativo = recessoRepo.buscarAtivo(hoje);
  const agendados = recessoRepo.listarAgendados(hoje);
  const blocos: string[] = [];
  if (ativo) blocos.push(mensagens.get("cmd_recesso_status_ativo", placeholders(ativo)));
  if (agendados.length > 0) {
    const linhas = agendados
      .map((r) => mensagens.get("cmd_recesso_status_linha", placeholders(r)))
      .join("\n");
    blocos.push(mensagens.get("cmd_recesso_status_agendados", { linhas }));
  }
  return blocos.length > 0 ? blocos.join("\n\n") : mensagens.get("cmd_recesso_status_vazio");
}

async function encerrar(interaction: ChatInputCommandInteraction, hoje: string): Promise<string> {
  const ativo = recessoRepo.buscarAtivo(hoje);
  if (!ativo) return mensagens.get("cmd_recesso_sem_ativo");
  recessoRepo.encerrar(ativo.id, hoje);
  const avisos = await enviarAvisosRecesso(interaction.client as Client<true>);
  const encerrado = { ...ativo, encerradoEm: hoje };
  return `${mensagens.get("cmd_recesso_encerrado", placeholders(encerrado))}\n${textoAvisos(avisos)}`;
}

function cancelar(interaction: ChatInputCommandInteraction, hoje: string): string {
  const agendados = recessoRepo.listarAgendados(hoje);
  if (agendados.length === 0) return mensagens.get("cmd_recesso_sem_agendado");

  const id = interaction.options.getInteger("id", false);
  if (id === null && agendados.length > 1) {
    return `${mensagens.get("cmd_recesso_cancelar_escolha")}\n\n${status(hoje)}`;
  }
  const alvo = id === null ? agendados[0] : agendados.find((r) => r.id === id);
  if (!alvo || !recessoRepo.cancelar(alvo.id, hoje)) {
    return mensagens.get("cmd_recesso_id_nao_encontrado", { id: String(id) });
  }
  return mensagens.get("cmd_recesso_cancelado", placeholders(alvo));
}

export const recessoCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("recesso")
    .setDescription("🐕 Gerencia períodos de recesso, sem cobrança de check-ins.")
    .addSubcommand((sub) =>
      sub
        .setName("iniciar")
        .setDescription("Inicia ou agenda um recesso e avisa os canais de orientação.")
        .addStringOption((option) =>
          option
            .setName("inicio")
            .setDescription("Primeiro dia do recesso (DD/MM/AAAA)")
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("fim")
            .setDescription("Último dia do recesso (DD/MM/AAAA)")
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName("status").setDescription("Mostra o recesso atual e os agendados."),
    )
    .addSubcommand((sub) =>
      sub
        .setName("encerrar")
        .setDescription("Encerra hoje o recesso em andamento e avisa os canais."),
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancelar")
        .setDescription("Cancela um recesso agendado que ainda não começou.")
        .addIntegerOption((option) =>
          option
            .setName("id")
            .setDescription("Número do recesso em /recesso status (se houver mais de um)")
            .setMinValue(1)
            .setRequired(false),
        ),
    ),
  orientadorOnly: true,
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const acao = interaction.options.getSubcommand(true);
    log.info(
      `Comando /recesso ${acao} disparado pelo orientador (${maskId(interaction.user.id)}).`,
    );

    const hoje = hojeIso(config.timezone);
    let resposta: string;
    switch (acao) {
      case "iniciar":
        resposta = await iniciar(interaction, hoje);
        break;
      case "encerrar":
        resposta = await encerrar(interaction, hoje);
        break;
      case "cancelar":
        resposta = cancelar(interaction, hoje);
        break;
      default:
        resposta = status(hoje);
    }
    await interaction.editReply(resposta);
  },
};
