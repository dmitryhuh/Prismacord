import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { DiscordInstall } from "./discord";

export type PatchState = "clean" | "patched" | "foreign";

const MARKER = "prismacord.json";

function paths(inst: DiscordInstall) {
  return {
    asar: join(inst.resourcesDir, "app.asar"),
    backup: join(inst.resourcesDir, "_app.asar"),
    appDir: join(inst.resourcesDir, "app"),
    marker: join(inst.resourcesDir, "app", MARKER),
  };
}

// clean   — оригинальный Discord, патча нет
// patched — наш патч установлен
// foreign — что-то необычное (другой мод или полуустановка), не трогаем
export function getState(inst: DiscordInstall): PatchState {
  const p = paths(inst);
  if (existsSync(p.backup) && existsSync(p.marker)) return "patched";
  if (existsSync(p.asar) && !existsSync(p.appDir) && !existsSync(p.backup)) return "clean";
  return "foreign";
}

export function isDiscordRunning(inst: DiscordInstall): boolean {
  try {
    const out = execFileSync("tasklist", ["/FO", "CSV", "/NH"], { encoding: "utf8" });
    return out.toLowerCase().includes(`"${inst.exeName.toLowerCase()}"`);
  } catch {
    return false; // не смогли проверить — не блокируем
  }
}

// Выполняет действие или только печатает его (dry-run).
class Ops {
  constructor(private dryRun: boolean) {}
  do(description: string, action: () => void) {
    console.log(`${this.dryRun ? "[dry-run] " : "  → "}${description}`);
    if (!this.dryRun) action();
  }
}

// Путь к ядру (появится в шаге 3): packages/core/dist/main.js
function defaultCorePath(): string {
  const here = dirname(fileURLToPath(import.meta.url)); // packages/installer/dist
  return resolve(here, "..", "..", "core", "dist", "main.js");
}

// Код загрузчика, который запустит Electron вместо app.asar.
function loaderSource(corePath: string): string {
  return `// Prismacord loader. Создан установщиком, не редактируйте.
try {
  require(${JSON.stringify(corePath)});
} catch (err) {
  console.error("[Prismacord] не удалось загрузить ядро:", err);
}
// Запускаем оригинальный Discord как обычно.
require("../_app.asar");
`;
}

function writeLoader(inst: DiscordInstall, ops: Ops) {
  const p = paths(inst);
  const corePath = defaultCorePath();
  ops.do("создать папку resources\\app", () => mkdirSync(p.appDir, { recursive: true }));
  ops.do("записать app\\package.json", () =>
    writeFileSync(join(p.appDir, "package.json"), JSON.stringify({ name: inst.pkgName, main: "index.js" }, null, 2)),
  );
  ops.do("записать app\\index.js (загрузчик)", () =>
    writeFileSync(join(p.appDir, "index.js"), loaderSource(corePath)),
  );
  ops.do("записать маркер prismacord.json", () =>
    writeFileSync(p.marker, JSON.stringify({ corePath, backup: "_app.asar" }, null, 2)),
  );
}

function assertClosed(inst: DiscordInstall, dryRun: boolean) {
  if (!isDiscordRunning(inst)) return;
  const msg = `${inst.label} сейчас запущен. Закройте его полностью (в том числе значок в трее).`;
  if (dryRun) console.log(`[dry-run] ВНИМАНИЕ: ${msg}`);
  else throw new Error(msg);
}

export function install(inst: DiscordInstall, dryRun: boolean) {
  const state = getState(inst);
  if (state === "patched") throw new Error("Патч уже установлен. Для обновления используйте repair.");
  if (state === "foreign") {
    throw new Error(
      "В папке resources найдено нестандартное состояние (возможно, установлен другой мод). " +
        "Ничего не меняю. Удалите другой мод или переустановите Discord.",
    );
  }
  assertClosed(inst, dryRun);

  const p = paths(inst);
  const ops = new Ops(dryRun);
  try {
    ops.do("переименовать app.asar → _app.asar (бэкап оригинала)", () => renameSync(p.asar, p.backup));
    writeLoader(inst, ops);
  } catch (err) {
    console.error("Ошибка установки, откатываю изменения…");
    rmSync(p.appDir, { recursive: true, force: true });
    if (existsSync(p.backup) && !existsSync(p.asar)) renameSync(p.backup, p.asar);
    throw err;
  }
}

export function uninstall(inst: DiscordInstall, dryRun: boolean) {
  if (getState(inst) !== "patched") throw new Error("Патч Prismacord не найден, откатывать нечего.");
  assertClosed(inst, dryRun);

  const p = paths(inst);
  if (existsSync(p.asar)) throw new Error("Одновременно есть app.asar и _app.asar. Нужна ручная проверка.");
  const ops = new Ops(dryRun);
  ops.do("удалить папку resources\\app", () => rmSync(p.appDir, { recursive: true, force: true }));
  ops.do("вернуть _app.asar → app.asar", () => renameSync(p.backup, p.asar));
}

// После обновления Discord: если патч есть — перезаписываем загрузчик,
// если Discord обновился до новой папки app-* и она чистая — ставим заново.
export function repair(inst: DiscordInstall, dryRun: boolean) {
  const state = getState(inst);
  if (state === "clean") return install(inst, dryRun);
  if (state === "foreign") throw new Error("Нестандартное состояние, repair невозможен.");
  assertClosed(inst, dryRun);
  writeLoader(inst, new Ops(dryRun));
}