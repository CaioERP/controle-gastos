import { join } from 'node:path';

export const PORT = 4310;

/** Pasta da instalação, fora do repositório. APP_HOME troca o destino (usado para testar). */
export const HOME =
  process.env.APP_HOME || join(process.env.LOCALAPPDATA ?? process.env.HOME ?? '.', 'controle-gastos');

export const ENV_FILE = join(HOME, 'app.env');
