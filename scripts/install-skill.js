// Instala a skill no Claude Code: cria um link em ~/.claude/skills/salvar-content-lab apontando para este repo.
import { mkdirSync, existsSync, lstatSync, symlinkSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const src = join(import.meta.dirname, '..', 'skill', 'salvar-content-lab');
const dir = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'skills');
const dest = join(dir, 'salvar-content-lab');

mkdirSync(dir, { recursive: true });
if (existsSync(dest) || (() => { try { lstatSync(dest); return true; } catch { return false; } })()) {
  if (!lstatSync(dest).isSymbolicLink()) {
    console.error(`${dest} já existe e não é um link. Remova ou renomeie e rode de novo.`);
    process.exit(1);
  }
  rmSync(dest);
}
symlinkSync(src, dest, 'dir');
console.log(`Skill instalada: ${dest} -> ${src}\nReinicie o Claude Code para ela aparecer.`);
