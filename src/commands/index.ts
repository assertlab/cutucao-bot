import { SlashCommand } from "./types";
import { ajudaCommand } from "./ajuda";
import { canaisCommand } from "./canais";
import { exportarCommand } from "./exportar";
import { limparCommand } from "./limpar";
import { recessoCommand } from "./recesso";
import { resumoCommand } from "./resumo";
import { statusCommand } from "./status";
import { templateCommand } from "./template";
import { testeBoasVindasCommand } from "./testeBoasVindas";
import { testeLembreteCommand } from "./testeLembrete";
import { usoCommand } from "./uso";

const todos: SlashCommand[] = [
  ajudaCommand,
  canaisCommand,
  exportarCommand,
  limparCommand,
  recessoCommand,
  resumoCommand,
  statusCommand,
  templateCommand,
  testeBoasVindasCommand,
  testeLembreteCommand,
  usoCommand,
];

export const commands: ReadonlyMap<string, SlashCommand> = new Map(
  todos.map((cmd) => [cmd.data.name, cmd]),
);
