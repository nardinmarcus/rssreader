const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// Order is part of the existing cache name, not script execution order.
const assets = ['app.js', 'periodicals.js', 'workspace-navigation.js', 'styles.css', 'lucide-icons.js'];

function syncShellVersions(dir, { check = false } = {}) {
  const versions = new Map(assets.map(file => [
    file, createHash('sha256').update(fs.readFileSync(path.join(dir, file))).digest('hex').slice(0, 12),
  ]));
  const cache = `namoo-shell-v1-${[...versions.values()].join('-')}`;
  const changes = [];
  for (const file of ['index.html', 'sw.js']) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    const pending = new Set(assets);
    let output = source.replace(/(["'])\/([\w.-]+\.(?:css|js))\?v=[^"']*\1/g, (_, quote, name) => {
      if (!pending.delete(name)) throw new Error(`${file}: unexpected or duplicate versioned asset ${name}`);
      return `${quote}/${name}?v=${versions.get(name)}${quote}`;
    });
    if (pending.size) throw new Error(`${file}: missing versioned assets: ${[...pending].join(', ')}`);
    if (file === 'sw.js') {
      const declaration = /^const SHELL_CACHE = 'namoo-shell-v1-[^']+';$/m;
      if (!declaration.test(source)) throw new Error('sw.js: missing shell cache declaration');
      output = output.replace(declaration, `const SHELL_CACHE = '${cache}';`);
    }
    if (source !== output) changes.push([file, output]);
  }
  // Validate both files before writing either one.
  if (!check) {
    for (const [file, output] of changes) fs.writeFileSync(path.join(dir, file), output);
  }
  return changes.map(([file]) => file);
}

if (require.main === module) {
  const check = process.argv.includes('--check');
  const changed = syncShellVersions(path.join(__dirname, '..', 'public'), { check });
  if (check && changed.length) {
    console.error(`Stale ${changed.join(', ')}. Run npm run shell:sync.`);
    process.exitCode = 1;
  } else if (changed.length) {
    console.log(`Updated ${changed.join(', ')}`);
  }
}

module.exports = { syncShellVersions };
