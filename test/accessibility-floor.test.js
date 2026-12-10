const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const appFunctions = require('./helpers/workspace-app');

const projectDir = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(projectDir, 'public', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');
const styles = fs.readFileSync(path.join(projectDir, 'public', 'styles.css'), 'utf8');
const design = fs.readFileSync(path.join(projectDir, 'DESIGN.md'), 'utf8');

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map(channel => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

function themeTokens(theme) {
  const block = styles.match(new RegExp(`\\n\\[data-theme="${theme}"\\] \\{([^}]+)\\}`));
  assert.ok(block, `expected the ${theme} theme block`);
  return Object.fromEntries([...block[1].matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{6});/g)].map(match => [match[1], match[2]]));
}

test('light tertiary text reaches 4.5:1 on every surface it is set on and stays distinct from secondary text', () => {
  const light = themeTokens('light');
  for (const surface of ['--bg-0', '--bg-1', '--bg-2', '--bg-3', '--surface']) {
    assert.ok(contrast(light['--text-2'], light[surface]) >= 4.5, `${surface}: ${contrast(light['--text-2'], light[surface]).toFixed(2)}`);
  }
  assert.ok(contrast(light['--text-1'], light['--bg-0']) - contrast(light['--text-2'], light['--bg-0']) >= 2);
  assert.ok(design.includes(`light-text-tertiary: "${light['--text-2']}"`));
  assert.ok(design.includes(`| Tertiary text \`--text-2\` | \`${light['--text-2']}\` |`));
});

test('reader-shell tertiary text reaches 4.5:1 on every reader surface, including hovered and selected rows', () => {
  const mix = (rgb, alpha, base) => '#' + [1, 3, 5]
    .map((index, channel) => Math.round(rgb[channel] * alpha + parseInt(base.slice(index, index + 2), 16) * (1 - alpha)).toString(16).padStart(2, '0'))
    .join('');
  for (const theme of ['light', 'dark']) {
    const block = styles.match(new RegExp(`:root\\[data-theme="${theme}"\\] \\{([^}]*--fr-text-3[^}]*)\\}`));
    assert.ok(block, `expected the ${theme} reader-shell token block`);
    const tokens = Object.fromEntries([...block[1].matchAll(/(--fr-[a-z0-9-]+):\s*([^;]+);/g)].map(match => [match[1], match[2].trim()]));
    const overlay = tokens['--fr-active'].match(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/);
    assert.ok(overlay, `${theme}: --fr-active must be an rgba overlay`);
    const rgb = overlay.slice(1, 4).map(Number);
    const surfaces = {
      side: tokens['--fr-side'],
      canvas: tokens['--fr-canvas'],
      field: tokens['--fr-field'],
      'active row': mix(rgb, Number(overlay[4]), tokens['--fr-canvas']),
      'active source': mix(rgb, Number(overlay[4]), tokens['--fr-side']),
    };
    for (const [name, surface] of Object.entries(surfaces)) {
      const ratio = contrast(tokens['--fr-text-3'], surface);
      assert.ok(ratio >= 4.5, `${theme} ${name} ${surface}: ${ratio.toFixed(2)}`);
    }
  }
});

test('functional interface text never drops below 11px', () => {
  const decorative = [
    '.onepage-source > span',
    '.feed-drag-handle',
    '.feed-item .letter-icon',
    '.agent-open-dot',
    '.ai-template-logo',
  ];
  const undersized = [];
  let selector = '';
  styles.split('\n').forEach((line, index) => {
    if (/\{\s*$/.test(line)) selector = line.replace(/\{\s*$/, '').trim();
    const size = line.match(/font-size:\s*([0-9.]+)px/);
    if (size && Number(size[1]) > 0 && Number(size[1]) < 11 && !decorative.includes(selector)) {
      undersized.push(`${index + 1}: ${selector} ${size[1]}px`);
    }
  });
  assert.deepEqual(undersized, []);
  assert.match(design, /辅助信息为 11–11\.5px/);
  assert.doesNotMatch(design, /10\.5–11\.5px/);
});

test('every overlay modal is announced as a labelled modal dialog', () => {
  const modals = [...html.matchAll(/<div id="([a-z-]+-modal)" class="modal hidden">\s*<div class="modal-box [^"]*"([^>]*)>([\s\S]*?)<\/header>/g)];
  assert.deepEqual(modals.map(match => match[1]), [
    'auth-modal', 'source-discovery-modal', 'agent-prompt-modal', 'ai-config-modal',
  ]);
  for (const [, id, attributes, header] of modals) {
    assert.match(attributes, /role="dialog"/, id);
    assert.match(attributes, /aria-modal="true"/, id);
    assert.match(attributes, /tabindex="-1"/, id);
    const labelledBy = attributes.match(/aria-labelledby="([a-z-]+)"/);
    assert.ok(labelledBy, `${id} needs aria-labelledby`);
    assert.match(header, new RegExp(`<h2 id="${labelledBy[1]}">`), id);
  }
});

test('Tab stays inside the open modal and wraps at both ends', () => {
  const context = {};
  appFunctions(context, ['modalTabTarget']);
  const [first, middle, last] = [{ name: 'first' }, { name: 'middle' }, { name: 'last' }];
  const items = [first, middle, last];
  assert.equal(context.modalTabTarget(items, last, false), first);
  assert.equal(context.modalTabTarget(items, first, true), last);
  assert.equal(context.modalTabTarget(items, middle, false), null);
  assert.equal(context.modalTabTarget(items, middle, true), null);
  assert.equal(context.modalTabTarget(items, { name: 'outside' }, false), first);
  assert.equal(context.modalTabTarget(items, { name: 'outside' }, true), last);
  assert.equal(context.modalTabTarget([], first, false), null);
});

test('modals take focus when opened and hand it back to their opener when closed', () => {
  assert.match(app, /\$\$\('\.modal'\)\.forEach\(watchModalFocus\);/);
  const watch = app.slice(app.indexOf('function watchModalFocus('), app.indexOf('\n}', app.indexOf('function watchModalFocus(')));
  assert.match(watch, /new MutationObserver\(/);
  assert.match(watch, /attributeFilter: \['class'\]/);
  assert.match(watch, /opener = document\.activeElement;/);
  assert.match(watch, /opener\.focus\(\);/);
  const trap = app.slice(app.indexOf('function trapModalTab('), app.indexOf('\n}', app.indexOf('function trapModalTab(')));
  assert.match(trap, /dialog\[open\]/);
  assert.match(trap, /modalTabTarget\(modalFocusables\(modal\), document\.activeElement, event\.shiftKey\)/);
  assert.match(app, /if \(e\.key === 'Tab'\) \{\s*trapModalTab\(e\);\s*return;\s*\}/);
  assert.equal((app.match(/document\.addEventListener\('keydown', /g) || []).length, 1);
});

test('the sign-in form labels its fields and presents one primary action', () => {
  const form = html.match(/<form id="auth-form" class="auth-form">([\s\S]*?)<\/form>/);
  assert.ok(form);
  assert.match(form[1], /<label>\s*<span>邮箱<\/span>\s*<input id="auth-email"[^>]*>\s*<\/label>/);
  assert.match(form[1], /<label>\s*<span>密码<\/span>\s*<input id="auth-password"[^>]*>\s*<\/label>/);
  assert.match(form[1], /<label id="auth-name-field" class="hidden">\s*<span>显示名<\/span>\s*<input id="auth-name"[^>]*>\s*<\/label>/);
  assert.doesNotMatch(form[1], /placeholder="(邮箱|显示名)"/);
  assert.match(form[1], /<button id="auth-submit" class="ghost-btn primary" type="submit">/);
  assert.match(app, /\$\('#auth-name-field'\)\.classList\.toggle\('hidden', state\.authMode !== 'register'\);/);
  assert.match(styles, /\.submit-link-form label,\n\.auth-form label \{/);
});
