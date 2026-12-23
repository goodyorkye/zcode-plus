import fs from 'node:fs';
import path from 'node:path';

const marker = '.zcode-plus-runtime';
const files = ['package.json', 'marketplace.json', 'plugin/.zcode-plugin/plugin.json',
  'plugin/extension.mjs', ...fs.readdirSync(new URL('.', import.meta.url))
    .filter(file => file.endsWith('.mjs')).map(file => 'src/' + file)];

export function managedRoot(source, data) {
  return path.basename(path.dirname(source)) === 'node_modules'
    ? path.resolve(data, 'zcode-plus', 'runtime') : source;
}

export function isInstallation(root) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    return pkg.name === 'zcode-plus' && pkg.bin?.['zcode-plus']?.replaceAll('\\','/') === 'bin/zcode-plus.mjs'
      && fs.existsSync(path.join(root, 'src', 'mcp-server.mjs'));
  } catch { return false; }
}

export function canMigrate(entry) {
  const script = entry?.args?.[0];
  if (entry?.type !== 'stdio' || !Array.isArray(entry.args) || entry.args.length !== 1 ||
      typeof script !== 'string' || !path.isAbsolute(script)) return false;
  const root = path.dirname(path.dirname(script));
  if (script !== path.join(root, 'src', 'mcp-server.mjs')) return false;
  return isInstallation(root) || (!fs.existsSync(root) &&
    /[/\\]_npx[/\\][a-f0-9]+[/\\]node_modules[/\\]zcode-plus$/.test(root));
}

function owned(root) {
  return !fs.lstatSync(root).isSymbolicLink() &&
    fs.readFileSync(path.join(root, marker), 'utf8') === 'zcode-plus\n' && isInstallation(root);
}

// Copy only runtime files. Keep the previous complete tree until staging succeeds.
export function prepareRuntime(source, root, version) {
  if (source === root) return;
  const parent = path.dirname(root);
  fs.mkdirSync(parent, {recursive:true});
  const backup = root + '.previous';
  if (fs.existsSync(backup) && !fs.existsSync(root) && owned(backup)) fs.renameSync(backup,root);
  const exists = fs.existsSync(root);
  if (exists) {
    if (!owned(root)) throw new Error('Unmanaged runtime directory: ' + root);
    if (JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version === version) return;
  }
  const tmp = fs.mkdtempSync(path.join(parent,'stage-'));
  try {
    for (const file of files) {
      const dest = path.join(tmp,file);
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      fs.copyFileSync(path.join(source,file),dest);
    }
    if (!isInstallation(tmp)) throw new Error('Incomplete staged runtime');
    fs.writeFileSync(path.join(tmp,marker),'zcode-plus\n');
    if (exists) fs.renameSync(root,backup);
    try { fs.renameSync(tmp,root); }
    catch (error) {
      if (exists && !fs.existsSync(root)) fs.renameSync(backup,root);
      throw error;
    }
    if (exists) fs.rmSync(backup,{recursive:true});
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
}

export function removeRuntime(source, root) {
  if (source !== root && fs.existsSync(root) && owned(root)) fs.rmSync(root,{recursive:true});
}
