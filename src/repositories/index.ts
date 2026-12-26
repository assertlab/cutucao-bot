import { db } from "../database";
import { SQLiteCheckinRepository } from "./checkinRepository";
import { SQLiteRecessoRepository } from "./recessoRepository";

export { configRepo } from "./configRepository";
export type { IConfigRepository } from "./configRepository";
export type {
  ICheckinRepository,
  CheckinRow,
  Nivel,
  CheckinFilter,
  ContagemPorNivel,
} from "./checkinRepository";
export { SQLiteCheckinRepository } from "./checkinRepository";
export type { IRecessoRepository, Recesso, TipoAviso } from "./recessoRepository";
export { SQLiteRecessoRepository } from "./recessoRepository";

export const checkinRepo = new SQLiteCheckinRepository(db);
export const recessoRepo = new SQLiteRecessoRepository(db);
