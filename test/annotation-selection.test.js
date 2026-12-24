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

function createPopoverContext({ highlightSupported = true, signedIn = true } = {}) {
  const classes = new Set(['hidden']);
  const registry = new Map();
  const selectedRange = { getBoundingClientRect: () => ({ left: 400, top: 300, right: 600, bottom: 330, width: 200, height: 30 }) };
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
      contains: value => classes.has(value),
    },
    offsetWidth: 300,
    offsetHeight: 40,
    style: {},
  };
  const input = {
    value: 'stale text',
    focus() {
      focusCalls += 1;
    },
  };
  const elements = {
    '#annotation-popover': popover,
    '#annotation-popover-input': input,
    '#reader-pane': { getBoundingClientRect: () => ({ left: 200, top: 0, right: 1200, bottom: 900 }) },
    '#reader-pane .reader-topbar': { getBoundingClientRect: () => ({ bottom: 50 }) },
  };
  const context = {
    ANNOTATION_DRAFT_HIGHLIGHT_NAME: 'annotation-draft',
    state: { annotationDraft: null },
    window: {
      CSS: highlightSupported ? { highlights: registry } : {},
      Highlight: highlightSupported ? FakeHighlight : undefined,
      innerWidth: 1280,
      innerHeight: 900,
      matchMedia: () => ({ matches: false }),
    },
    requireAuth: () => signedIn,
    $: selector => elements[selector],
  };
  vm.createContext(context);
  vm.runInContext([
    'clearAnnotationDraftHighlight', 'showAnnotationDraftHighlight', 'hideAnnotationPopover', 'showAnnotationPopover',
    'openAnnotationNote', 'annotationPopoverPosition', 'placeAnnotationPopover',
  ].map(extractFunction).join('\n'), context);

  return {
    classes,
    context,
    get focusCalls() { return focusCalls; },
    input,
    popover,
    registry,
    selectedRange,
    open() {
      context.showAnnotationPopover({
        surface: 'original', quote: 'selected text', selectedText: 'selected text',
        prefix: 'before', suffix: 'after', assetId: 'asset-1', contentHash: 'hash-1', range: selectedRange,
      });
    },
  };
}

test('selecting text opens a toolbar above it and leaves focus and the native selection alone', () => {
  const fixture = createPopoverContext();
  fixture.open();

  assert.equal(fixture.classes.has('hidden'), false);
  assert.equal(fixture.classes.has('noting'), false);
  assert.equal(fixture.focusCalls, 0);
  assert.equal(fixture.registry.size, 0);
  assert.equal(fixture.input.value, '');
  assert.deepEqual({ ...fixture.popover.style }, { left: '350px', top: '252px', visibility: '' });
});

test('writing a note keeps the passage painted until the popover closes', () => {
  const fixture = createPopoverContext();
  fixture.open();
  fixture.context.openAnnotationNote();

  assert.equal(fixture.classes.has('noting'), true);
  assert.equal(fixture.focusCalls, 1);
  assert.equal(fixture.registry.get('annotation-draft').ranges[0], fixture.selectedRange);

  fixture.context.hideAnnotationPopover();
  assert.equal(fixture.registry.has('annotation-draft'), false);
  assert.equal(fixture.context.state.annotationDraft, null);
  assert.equal(fixture.classes.has('hidden'), true);

  fixture.open();
  assert.equal(fixture.classes.has('noting'), false, 'the next selection starts at the toolbar');
});

test('the note opens without custom highlights, and only for signed-in readers', () => {
  const unsupported = createPopoverContext({ highlightSupported: false });
  unsupported.open();
  unsupported.context.openAnnotationNote();
  assert.equal(unsupported.focusCalls, 1);

  const signedOut = createPopoverContext({ signedIn: false });
  signedOut.open();
  signedOut.context.openAnnotationNote();
  assert.equal(signedOut.classes.has('noting'), false);
  assert.equal(signedOut.focusCalls, 0);
});

test('the popover stays inside the reading pane and off the selected text', () => {
  const { annotationPopoverPosition: place } = createPopoverContext().context;
  const bounds = { left: 212, right: 1188, top: 58, bottom: 888 };
  const at = (top, bottom, preferBelow = false) => ({
    ...place({ left: 220, width: 40, top, bottom }, 300, 40, bounds, preferBelow),
  });
  assert.deepEqual(at(300, 330), { left: 212, top: 252 });
  assert.deepEqual(at(70, 100), { left: 212, top: 108 }, 'no room above');
  assert.deepEqual(at(300, 330, true), { left: 212, top: 338 }, 'touch');
  assert.deepEqual(at(840, 870, true), { left: 212, top: 792 }, 'touch near the bottom');
  assert.deepEqual(at(-200, 2000), { left: 212, top: 848 }, 'passage taller than the pane');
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
