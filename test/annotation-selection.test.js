const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectDir = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(projectDir, 'public', 'app.js'), 'utf8');
const styles = fs.readFileSync(path.join(projectDir, 'public', 'styles.css'), 'utf8');

function extractFunction(name) {
  const start = app.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `expected ${name}() in public/app.js`);
  const bodyStart = app.indexOf('{', start);
  let depth = 0;
  for (let index = bodyStart; index < app.length; index += 1) {
    if (app[index] === '{') depth += 1;
    if (app[index] === '}') depth -= 1;
    if (depth === 0) return app.slice(start, index + 1);
  }
  throw new Error(`could not extract ${name}()`);
}

function createPopoverContext({ highlightSupported }) {
  const classes = new Set(['hidden']);
  const registry = new Map();
  const selectedRange = { id: 'selected-range' };
  let focusCalls = 0;
  class FakeHighlight {
    constructor(...ranges) {
      this.ranges = ranges;
    }
  }
  const popover = {
    classList: {
      add: value => classes.add(value),
      remove: value => classes.delete(value),
    },
    style: {},
  };
  const input = {
    value: 'stale text',
    focus() {
      focusCalls += 1;
    },
  };
  const quote = { textContent: '' };
  const elements = {
    '#annotation-popover': popover,
    '#annotation-popover-input': input,
    '#annotation-popover-quote': quote,
  };
  const context = {
    ANNOTATION_DRAFT_HIGHLIGHT_NAME: 'annotation-draft',
    ANNOTATION_SURFACE_LABELS: { original: '原文' },
    state: { annotationDraft: null },
    window: {
      CSS: highlightSupported ? { highlights: registry } : {},
      Highlight: highlightSupported ? FakeHighlight : undefined,
      innerWidth: 1280,
      innerHeight: 900,
    },
    $: selector => elements[selector],
    setTimeout: callback => callback(),
  };
  vm.createContext(context);
  vm.runInContext([
    extractFunction('clearAnnotationDraftHighlight'),
    extractFunction('showAnnotationDraftHighlight'),
    extractFunction('hideAnnotationPopover'),
    extractFunction('showAnnotationPopover'),
  ].join('\n'), context);

  return {
    classes,
    context,
    get focusCalls() { return focusCalls; },
    input,
    quote,
    registry,
    selectedRange,
  };
}

test('annotation popover keeps a focus-independent highlight until it closes', () => {
  const fixture = createPopoverContext({ highlightSupported: true });
  const selection = {
    surface: 'original',
    quote: 'selected text',
    selectedText: 'selected text',
    prefix: 'before',
    suffix: 'after',
    assetId: 'asset-1',
    contentHash: 'hash-1',
    rect: { left: 120, bottom: 180 },
    range: fixture.selectedRange,
  };

  fixture.context.showAnnotationPopover(selection);

  const highlight = fixture.registry.get('annotation-draft');
  assert.ok(highlight, 'expected the selected range to remain painted');
  assert.equal(highlight.ranges[0], fixture.selectedRange);
  assert.equal(fixture.focusCalls, 1, 'supported browsers should keep the existing autofocus');
  assert.equal(fixture.classes.has('hidden'), false);
  assert.equal(fixture.quote.textContent, '原文：selected text');

  fixture.context.hideAnnotationPopover();

  assert.equal(fixture.registry.has('annotation-draft'), false);
  assert.equal(fixture.context.state.annotationDraft, null);
  assert.equal(fixture.classes.has('hidden'), true);
});

test('annotation popover preserves the native selection when custom highlights are unavailable', () => {
  const fixture = createPopoverContext({ highlightSupported: false });

  fixture.context.showAnnotationPopover({
    surface: 'original',
    quote: 'fallback text',
    selectedText: 'fallback text',
    prefix: '',
    suffix: '',
    assetId: '',
    contentHash: '',
    rect: { left: 20, bottom: 40 },
    range: fixture.selectedRange,
  });

  assert.equal(fixture.focusCalls, 0, 'autofocus would clear the only visible native selection');
  assert.equal(fixture.classes.has('hidden'), false);
});

test('selection context clones the live range and the draft highlight has visible styling', () => {
  const selectionContext = extractFunction('selectionAnnotationContext');
  assert.match(selectionContext, /range:\s*range\.cloneRange\(\)/);
  assert.match(styles, /::highlight\(annotation-draft\)\s*\{[^}]*background-color:/s);
});

function createDraftCopyContext({
  draft = { selectedText: 'source quote', quote: 'fallback quote' },
  inputSelection = [0, 0],
  domSelectionCollapsed = true,
} = {}) {
  const writes = [];
  let prevented = false;
  const context = {
    state: { annotationDraft: draft },
    window: {
      getSelection: () => ({ isCollapsed: domSelectionCollapsed }),
    },
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('handleAnnotationDraftCopy'), context);
  const event = {
    currentTarget: {
      selectionStart: inputSelection[0],
      selectionEnd: inputSelection[1],
    },
    clipboardData: {
      setData: (type, value) => writes.push({ type, value }),
    },
    preventDefault: () => { prevented = true; },
  };
  return {
    context,
    event,
    writes,
    get prevented() { return prevented; },
  };
}

test('Command+C copies the cached annotation selection without closing the popover', () => {
  const fixture = createDraftCopyContext();

  fixture.context.handleAnnotationDraftCopy(fixture.event);

  assert.deepEqual(fixture.writes, [{ type: 'text/plain', value: 'source quote' }]);
  assert.equal(fixture.prevented, true);
  assert.equal(fixture.context.state.annotationDraft.selectedText, 'source quote');
  assert.match(app, /\$\('#annotation-popover-input'\)\.oncopy\s*=\s*handleAnnotationDraftCopy/);
});

test('Command+C preserves native copying for an explicit textarea or document selection', () => {
  const textareaSelection = createDraftCopyContext({ inputSelection: [0, 5] });
  textareaSelection.context.handleAnnotationDraftCopy(textareaSelection.event);
  assert.deepEqual(textareaSelection.writes, []);
  assert.equal(textareaSelection.prevented, false);

  const documentSelection = createDraftCopyContext({ domSelectionCollapsed: false });
  documentSelection.context.handleAnnotationDraftCopy(documentSelection.event);
  assert.deepEqual(documentSelection.writes, []);
  assert.equal(documentSelection.prevented, false);
});

test('highlights that load before the article are not flagged as an old version', () => {
  const root = { loading: true, textContent: '加载内容中…', querySelector: () => (root.loading ? {} : null) };
  const cards = [];
  const context = {
    ANNOTATION_SURFACES: ['original'],
    state: { annotations: [] },
    $: selector => (selector === '#reader-content' ? root : null),
    normalizeAnnotationSurface: () => 'original',
    normalizeAnnotationText: value => String(value).trim(),
    clearAnnotationMarks() {},
    markAnnotationAnchor: () => true,
    renderAnnotationActionList(_container, visible) { cards.push(visible); },
    renderAnnotationSideMeta() {},
    renderAnnotationMargins() {},
    placeAnnotationMarginCards() {},
    requestAnimationFrame() {},
    getWorkspaceNavigation: () => ({ current: () => ({ isCurrent: () => true }) }),
  };
  vm.createContext(context);
  vm.runInContext([
    'annotationSurfaceRoot', 'annotationHashText', 'currentAnnotationVersion', 'isContentLoading',
    'annotationVersionState', 'applyTextAnnotations', 'visibleAnnotationsForReader', 'renderAnnotationMarksAndCards',
  ].map(extractFunction).join('\n'), context);
  const render = () => { context.renderAnnotationMarksAndCards(); return cards.at(-1)[0]; };

  context.state.annotations = [{ id: 'one', surface: 'original', contentHash: context.annotationHashText('Article text') }];
  assert.equal(render().versionState, 'current');
  assert.equal(render().anchorMissing, false);

  Object.assign(root, { loading: false, textContent: 'Article text' });
  assert.equal(render().versionState, 'current');
  root.textContent = 'Edited article text';
  assert.equal(render().versionState, 'stale');
});

test('replacing the article or translation text refreshes highlight cards with the marks', () => {
  for (const name of ['renderOriginalContent', 'renderTranslation', 'renderVersionedTranslation']) {
    const start = app.indexOf(`function ${name}(`);
    assert.match(app.slice(start, app.indexOf('\n}\n', start)), /renderAnnotationMarksAndCards\(\)/, name);
  }
});
