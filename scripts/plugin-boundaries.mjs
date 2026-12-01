// Plugin source boundaries. A plugin may use its own files, public SDK and npm packages, and the
// shared workspace packages under packages/ through their declared package exports. It may not
// import another plugin's source by relative path or read another plugin's configuration entry;
// shared logic and the documented read-only config resolvers live in packages/ instead.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = /\.(?:[cm]?js|[cm]?ts)$/;
// Static import/export, dynamic import() and require() specifiers.
const SPECIFIER = /\b(?:import|export)\s[^'"`;]*?\bfrom\s*(['"])([^'"]+)\1|\bimport\s*(['"])([^'"]+)\3|\b(?:import|require)\s*\(\s*(['"])([^'"]+)\5\s*\)/g;
// `entries?.['id']`, `entries['id']` and `entries?.["id"]` on a host plugins config.
const ENTRY_READ = /\bentries\s*(?:\?\.)?\s*\[\s*(['"])([^'"]+)\1\s*\]/g;

function sourceFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(path));
    else if (entry.isFile() && SOURCE.test(entry.name)) files.push(path);
  }
  return files;
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const inside = (path, directory) => path === directory || path.startsWith(directory + sep);
const readJson = path => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};

/** Every boundary violation under `root`, as `{ file, line, rule, detail }` with repo-relative paths. */
export function findPluginBoundaryViolations(root) {
  const violations = [];
  const pluginsDir = resolve(root, 'plugins');
  const packagesDir = resolve(root, 'packages');
  const workspacePackages = new Map();
  if (existsSync(packagesDir)) {
    for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const name = readJson(join(packagesDir, entry.name, 'package.json')).name;
      if (name) workspacePackages.set(name, join(packagesDir, entry.name));
    }
  }
  const report = (file, text, index, rule, detail) =>
    violations.push({ file: relative(root, file), line: lineOf(text, index), rule, detail });

  const plugins = existsSync(pluginsDir) ? readdirSync(pluginsDir, { withFileTypes: true }).filter(entry => entry.isDirectory()) : [];
  for (const plugin of plugins) {
    const pluginDir = join(pluginsDir, plugin.name);
    const manifest = readJson(join(pluginDir, 'openclaw.plugin.json'));
    const pkg = readJson(join(pluginDir, 'package.json'));
    const declared = new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies }));
    const ownId = manifest.id ?? plugin.name;
    for (const file of sourceFiles(pluginDir)) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(SPECIFIER)) {
        const specifier = match[2] ?? match[4] ?? match[6];
        if (specifier.startsWith('.')) {
          const target = resolve(dirname(file), specifier);
          if (inside(target, pluginsDir) && !inside(target, pluginDir))
            report(file, text, match.index, 'cross-plugin-import', `${specifier} reaches another plugin's source; move shared code to packages/`);
          else if (inside(target, packagesDir))
            report(file, text, match.index, 'package-relative-import', `${specifier} bypasses the package exports; import the package by name`);
          continue;
        }
        const scoped = specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
        if (workspacePackages.has(scoped) && !declared.has(scoped))
          report(file, text, match.index, 'undeclared-workspace-package', `${scoped} is not a dependency in plugins/${plugin.name}/package.json`);
      }
      for (const match of text.matchAll(ENTRY_READ)) {
        if (match[2] !== ownId)
          report(file, text, match.index, 'cross-plugin-config', `reads plugin entry '${match[2]}'; resolve shared configuration through a packages/ resolver`);
      }
    }
  }
  for (const [, packageDir] of workspacePackages) {
    for (const file of sourceFiles(packageDir)) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(SPECIFIER)) {
        const specifier = match[2] ?? match[4] ?? match[6];
        if (specifier.startsWith('.') && !inside(resolve(dirname(file), specifier), packageDir))
          report(file, text, match.index, 'package-escape-import', `${specifier} leaves the package; packages depend only on other packages by name`);
      }
    }
  }
  return violations;
}

/** The read-only resolvers in packages/ are the only places allowed to name another plugin's entry. */
export function formatViolations(violations) {
  return violations.map(v => `${v.file}:${v.line} [${v.rule}] ${v.detail}`).join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const violations = findPluginBoundaryViolations(fileURLToPath(new URL('../', import.meta.url)));
  if (violations.length) {
    console.error(formatViolations(violations));
    process.exit(1);
  }
  console.log('Plugin boundaries OK');
}
