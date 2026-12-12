import { createInterface } from "node:readline/promises";
import { findInstalls, type Branch, type DiscordInstall } from "./discord";
import { getState, install, repair, uninstall } from "./patcher";

const DISCLAIMER = `
============================================================
 Prismacord: неофициальный проект, не связан с Discord Inc.
============================================================
 • Клиентские моды могут нарушать Условия использования Discord.
   Вы используете Prismacord на свой риск, аккаунт может быть
   ограничен или заблокирован.
 • Prismacord не работает с вашим токеном, не отправляет
   запросы к API Discord и не меняет данные аккаунта.
 • После обновления Discord патч пропадает: запустите repair.
 • Откат: команда uninstall возвращает оригинальные файлы.
============================================================
`;

const USAGE = `Использование: node dist/cli.mjs <status|install|uninstall|repair> [--branch stable|ptb|canary] [--dry-run]`;

function parseArgs(argv: string[]) {
  const args = argv.slice(2);
  const command = args[0];
  const dryRun = args.includes("--dry-run");
  const i = args.indexOf("--branch");
  const branch = i >= 0 ? (args[i + 1] as Branch) : undefined;
  return { command, dryRun, branch };
}

async function pickInstall(installs: DiscordInstall[], branch?: Branch): Promise<DiscordInstall> {
  if (branch) {
    const found = installs.find((x) => x.branch === branch);
    if (!found) throw new Error(`Установка ${branch} не найдена.`);
    return found;
  }
  if (installs.length === 1) return installs[0]!;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  installs.forEach((x, n) => console.log(`  ${n + 1}. ${x.label} (${x.versionDir})`));
  const answer = await rl.question("Выберите номер: ");
  rl.close();
  const chosen = installs[Number(answer) - 1];
  if (!chosen) throw new Error("Неверный выбор.");
  return chosen;
}

async function confirmRisks(): Promise<void> {
  console.log(DISCLAIMER);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question('Чтобы продолжить, введите "да": ');
  rl.close();
  if (answer.trim().toLowerCase() !== "да") throw new Error("Отменено пользователем.");
}

async function main() {
  const { command, dryRun, branch } = parseArgs(process.argv);
  if (!command || !["status", "install", "uninstall", "repair"].includes(command)) {
    console.log(USAGE);
    return;
  }

  const installs = findInstalls();
  if (installs.length === 0) throw new Error("Discord не найден в %LOCALAPPDATA%.");

  if (command === "status") {
    for (const x of installs) console.log(`${x.label} (${x.versionDir}): ${getState(x)}`);
    return;
  }

  const target = await pickInstall(installs, branch);
  console.log(`Цель: ${target.label} (${target.versionDir})`);
  if (dryRun) console.log("Режим dry-run: ничего не будет изменено.\n");
  else if (command !== "uninstall") await confirmRisks();

  if (command === "install") install(target, dryRun);
  if (command === "uninstall") uninstall(target, dryRun);
  if (command === "repair") repair(target, dryRun);
  console.log("\nГотово.");
}

main().catch((err) => {
  console.error(`\nОшибка: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});