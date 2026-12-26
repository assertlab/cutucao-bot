import { Client, MessageFlags, SlashCommandBuilder } from "discord.js";
import { config } from "../config";
import { jobLembrete } from "../jobs/lembrete";
import { mensagens } from "../mensagens";
import { recessoRepo } from "../repositories";
import { log, maskId } from "../utils/log";
import { hojeIso } from "../utils/recesso";
import { currentIsoWeek } from "../utils/semana";
import { SlashCommand } from "./types";

export const testeLembreteCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("teste-lembrete")
    .setDescription(
      "🐕 (Debug) Dispara manualmente o job de lembrete de check-in agora.",
    ),
  orientadorOnly: true,
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    log.info(
      `Comando /teste-lembrete disparado pelo orientador (${maskId(interaction.user.id)}).`,
    );
    try {
      const isentas = recessoRepo.semanasIsentas(hojeIso(config.timezone));
      if (isentas.has(currentIsoWeek(config.timezone))) {
        await interaction.editReply(mensagens.get("cmd_teste_lembrete_recesso"));
        return;
      }
      await jobLembrete(interaction.client as Client<true>);
      await interaction.editReply(mensagens.get("cmd_teste_lembrete_sucesso"));
    } catch (err) {
      log.error("Falha ao executar /teste-lembrete.", err);
      await interaction.editReply(mensagens.get("cmd_teste_lembrete_erro"));
    }
  },
};
