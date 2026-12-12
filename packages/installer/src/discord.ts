import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export type Branch = "stable" | "ptb" | "canary";

export interface DiscordInstall {
  branch: Branch;
  label: string;
  exeName: string; // имя процесса, чтобы проверить, что Discord закрыт
  pkgName: string; // имя приложения для package.json загрузчика
  versionDir: string; // например app-1.0.9163
  resourcesDir: string;
}

const BRANCHES: Record<Branch, { folder: string; label: string; exe: string; pkg: string }> = {
  stable: { folder: "Discord", label: "Discord Stable", exe: "Discord.exe", pkg: "discord" },
  ptb: { folder: "DiscordPTB", label: "Discord PTB", exe: "DiscordPTB.exe", pkg: "discordptb" },
  canary: { folder: "DiscordCanary", label: "Discord Canary", exe: "DiscordCanary.exe", pkg: "discordcanary" },
};

// "app-1.0.9163" -> [1, 0, 9163]
function parseVersion(dirName: string): number[] {
  return dirName.replace("app-", "").split(".").map((n) => parseInt(n, 10) || 0);
}

function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function findInstalls(): DiscordInstall[] {
  if (process.platform !== "win32") {
    throw new Error("Пока поддерживается только Windows. Linux и macOS добавим позже.");
  }
  const base = process.env.LOCALAPPDATA;
  if (!base) throw new Error("Не найдена переменная окружения LOCALAPPDATA.");

  const found: DiscordInstall[] = [];
  for (const [branch, info] of Object.entries(BRANCHES) as [Branch, (typeof BRANCHES)[Branch]][]) {
    const root = join(base, info.folder);
    if (!existsSync(root)) continue;

    // Берём самую новую папку app-*, у Discord их бывает несколько.
    const versionDirs = readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^app-\d/.test(d.name))
      .map((d) => d.name)
      .sort((a, b) => compareVersions(parseVersion(b), parseVersion(a)));

    for (const versionDir of versionDirs) {
      const resourcesDir = join(root, versionDir, "resources");
      if (existsSync(resourcesDir)) {
        found.push({
          branch,
          label: info.label,
          exeName: info.exe,
          pkgName: info.pkg,
          versionDir,
          resourcesDir,
        });
        break;
      }
    }
  }
  return found;
}