import { Component, State, h } from '@stencil/core';
import {
  areaBounds,
  areaNames,
  brokenAreas,
  countTracks,
  EMPTY_AREA,
  formatAreas,
  GAP_PRESETS,
  gapPreset,
  GRID_LAYOUTS,
  isAreaName,
  matchGridLayout,
  paintAreas,
  parseAreas,
  readSmallScreen,
  removeAreaColumn,
  removeAreaRow,
  resizeAreas,
  smallerDisplays,
  type GridAreas,
  type SmallScreenChoice,
  DISPLAYS,
  equalColumns,
  findNode,
  formatAutoColumns,
  formatSpan,
  formatTracks,
  canonicalTag,
  getDisplay,
  inheritedStyles,
  inSvgContext,
  isBranch,
  isSvgOnlyTag,
  isClassName,
  parseAutoColumns,
  parseSpan,
  parseTracks,
  resolveStyles,
  shapeGeometry,
  SHAPE_PAINT,
  SHAPES,
  SVG_BRANCH_TAGS,
  tableSize,
  trackLabel,
  type Branch,
  type DisplayId,
  type GridSpan,
  type GridTrack,
  type Leaf,
  type StyleMap,
  isSafeAttr,
} from '@tree-weaver/core';
import { kitClasses } from '@tree-weaver/kits';
import {
  addRule,
  allKits,
  applyLayout,
  gridAreasEdit,
  setDisplay,
  setSmallScreen,
  setStyleValues,
  currentTree,
  extractClass,
  findRule,
  duplicateSelected,
  parentOf,
  removeSelected,
  select,
  selectParent,
  setStyleValue,
  showKit,
  showRule,
  tableEdit,
  toast,
  updateBranch,
  updateLeaf,
  wrapSelected,
} from '../../store/actions';
import { state } from '../../store/editor';
import { nodeKind, nodeLabel } from '../../utils/describe';
import { areaColor } from '../../utils/areas';
import { canvasElement } from '../../utils/frame';
import { Icon } from '../../utils/icons';
import { describeHref, matchStyles, type MatchedRule, type StyleGroup } from '../../utils/matched-styles';

interface FieldOpts {
  options?: string[];
  suggestions?: string[];
  placeholder?: string;
}

const TAGS = [
  'div', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav', 'figure', 'figcaption',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'a', 'strong', 'em', 'small', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'form', 'label', 'button', 'hr',
];

/** Tags offered inside a drawing. */
const SVG_TAGS = SVG_BRANCH_TAGS.filter((t) => !t.startsWith('fe'));

/** CSS properties that paint SVG, edited per display like any other style. */
const SVG_STYLE_FIELDS: [string, string][] = [
  ['fill', 'Fill'],
  ['stroke', 'Stroke'],
  ['stroke-width', 'Stroke width'],
  ['opacity', 'Opacity'],
  ['transform', 'Transform'],
  ['font-size', 'Font size'],
  ['text-anchor', 'Text anchor'],
  ['display', 'Display'],
];

const ATTR_LABELS: Record<string, string> = {
  x: 'X', y: 'Y', width: 'Width', height: 'Height', rx: 'Radius x', ry: 'Radius y', cx: 'Center x', cy: 'Center y', r: 'Radius',
  x1: 'Start x', y1: 'Start y', x2: 'End x', y2: 'End y', points: 'Points', d: 'Path data', href: 'Uses', offset: 'Offset',
  'stop-color': 'Color', 'stop-opacity': 'Opacity', fill: 'Fill', stroke: 'Stroke', 'stroke-width': 'Stroke width', opacity: 'Opacity', transform: 'Transform',
};

const SUGGEST: Record<string, string[]> = {
  display: ['block', 'grid', 'flex', 'inline', 'inline-block', 'inline-flex', 'inline-grid', 'contents', 'none', 'table'],
  'flex-direction': ['row', 'row-reverse', 'column', 'column-reverse'],
  'flex-wrap': ['nowrap', 'wrap', 'wrap-reverse'],
  'justify-content': ['flex-start', 'center', 'flex-end', 'space-between', 'space-around', 'space-evenly', 'stretch'],
  'align-items': ['stretch', 'flex-start', 'center', 'flex-end', 'baseline', 'start', 'end'],
  'justify-items': ['stretch', 'start', 'center', 'end'],
  'align-self': ['auto', 'stretch', 'start', 'center', 'end', 'baseline'],
  'justify-self': ['auto', 'stretch', 'start', 'center', 'end'],
  'grid-auto-flow': ['row', 'column', 'dense', 'row dense', 'column dense'],
  'grid-template-columns': ['1fr', 'repeat(2, minmax(0, 1fr))', 'repeat(3, minmax(0, 1fr))', 'repeat(4, minmax(0, 1fr))', 'repeat(auto-fit, minmax(220px, 1fr))', '260px minmax(0, 1fr)'],
  'grid-column': ['auto', 'span 2', 'span 3', '1 / -1'],
  'grid-row': ['auto', 'span 2', '1 / -1'],
  'grid-template-areas': ['none', '"header header" "sidebar main"'],
  'grid-area': ['auto'],
  'text-align': ['left', 'center', 'right', 'justify', 'start', 'end'],
  'font-weight': ['300', '400', '500', '600', '700', '800'],
  position: ['static', 'relative', 'absolute', 'fixed', 'sticky'],
  overflow: ['visible', 'hidden', 'auto', 'scroll', 'clip'],
  gap: ['0', '0.5rem', '1rem', '1.5rem', '2rem'],
  width: ['auto', '100%', 'fit-content', 'min-content', 'max-content'],
  fill: ['none', 'currentColor', 'url(#gradient)'],
  stroke: ['none', 'currentColor'],
  'text-anchor': ['start', 'middle', 'end'],
  transform: ['rotate(45deg)', 'scale(1.5)', 'translate(10px, 10px)'],
};

const GROUPS: { title: string; fields: [string, string][] }[] = [
  { title: 'Spacing', fields: [['margin', 'Margin'], ['padding', 'Padding'], ['margin-inline', 'Margin x'], ['margin-block', 'Margin y']] },
  {
    title: 'Size',
    fields: [['width', 'Width'], ['height', 'Height'], ['min-width', 'Min width'], ['max-width', 'Max width'], ['min-height', 'Min height'], ['max-height', 'Max height'], ['aspect-ratio', 'Aspect ratio']],
  },
  {
    title: 'Typography',
    fields: [['font-family', 'Font'], ['font-size', 'Size'], ['font-weight', 'Weight'], ['line-height', 'Line height'], ['color', 'Color'], ['text-align', 'Align'], ['letter-spacing', 'Tracking']],
  },
  {
    title: 'Background & border',
    fields: [['background', 'Background'], ['border', 'Border'], ['border-radius', 'Radius'], ['box-shadow', 'Shadow'], ['opacity', 'Opacity'], ['overflow', 'Overflow']],
  },
  { title: 'Position', fields: [['position', 'Position'], ['inset', 'Inset'], ['top', 'Top'], ['left', 'Left'], ['z-index', 'Z-index']] },
];

/** Properties for the selected branch or leaf; styles edit the current display only. */
@Component({ tag: 'tw-inspector' })
export class TwInspector {
  @State() newClass = '';
  @State() extractName = '';
  @State() newAttr = { name: '', value: '' };
  @State() newDecl = { prop: '', value: '' };
  @State() stylesOpen = false;
  @State() styleFilter = '';
  /** The area name the painter paints with; `.` empties cells. */
  @State() brush = '';
  @State() newArea = '';
  /** The cell a paint drag started on, and the cell under the pointer now. */
  @State() paintFrom: [number, number] | null = null;
  @State() paintTo: [number, number] | null = null;
  /** Commits a paint drag that ends anywhere on the page. */
  private endPaint: (() => void) | null = null;

  connectedCallback() {
    const up = () => this.endPaint?.();
    window.addEventListener('pointerup', up);
    this.disconnect = () => window.removeEventListener('pointerup', up);
  }

  disconnectedCallback() {
    this.disconnect?.();
  }

  private disconnect?: () => void;

  private styleField(branch: Branch, prop: string, label: string, opts: FieldOpts = {}) {
    const display = state.display as DisplayId;
    const own = branch.styles[display]?.[prop] ?? '';
    const inherited = inheritedStyles(branch.styles, display)[prop];
    const listId = opts.suggestions || SUGGEST[prop] ? `tw-dl-${prop}` : undefined;
    const commit = (value: string) => setStyleValue(branch.id, prop, value || null);
    return (
      <div class={{ field: true, overridden: own !== '' }} key={`${branch.id}:${display}:${prop}`}>
        <label htmlFor={`f-${prop}`} title={prop}>
          {label}
        </label>
        {opts.options ? (
          <select id={`f-${prop}`} class="select" onChange={(e) => commit((e.target as HTMLSelectElement).value)}>
            <option value="" selected={own === ''}>
              {inherited ? `${inherited} (inherited)` : '—'}
            </option>
            {opts.options.map((o) => (
              <option value={o} selected={own === o}>
                {o}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={`f-${prop}`}
            class="input mono"
            value={own}
            placeholder={inherited ?? opts.placeholder ?? ''}
            list={listId}
            onChange={(e) => commit((e.target as HTMLInputElement).value)}
          />
        )}
        <button class="icon-btn clear" title={`Clear ${prop} on this display`} aria-label={`Clear ${prop}`} onClick={() => commit('')}>
          <Icon name="x" />
        </button>
      </div>
    );
  }

  private renderDatalists() {
    return (
      <div hidden>
        {Object.entries(SUGGEST).map(([prop, values]) => (
          <datalist id={`tw-dl-${prop}`}>
            {values.map((v) => (
              <option value={v} />
            ))}
          </datalist>
        ))}
        <datalist id="tw-dl-tags">
          {TAGS.map((t) => (
            <option value={t} />
          ))}
        </datalist>
        <datalist id="tw-dl-svg-tags">
          {SVG_TAGS.map((t) => (
            <option value={t} />
          ))}
        </datalist>
        <datalist id="tw-dl-classes">
          {kitClasses(allKits()).map((c) => (
            <option value={c} />
          ))}
        </datalist>
      </div>
    );
  }

  private renderHead(node: Branch | Leaf, isRoot: boolean) {
    const display = getDisplay(state.display as DisplayId);
    const inherits = display.inherits.map((d) => getDisplay(d).label).join(' → ');
    return (
      <div class="inspector-head">
        <h2>
          <span class="grow">{isRoot ? 'Tree body' : nodeLabel(node)}</span>
          {!isRoot && (
            <button class="icon-btn" title="Select parent (Esc)" aria-label="Select parent" onClick={selectParent}>
              <Icon name="parent" />
            </button>
          )}
        </h2>
        <div class="tagline">
          {isBranch(node) ? 'branch' : 'leaf'} · {nodeKind(node)}
          {isBranch(node) && node.type ? ` · ${node.type}` : ''}
        </div>
        {isBranch(node) && (
          <div class="display-note">
            <Icon name="info" />
            <span>
              Styling <strong>{display.label}</strong>
              {inherits ? `, inheriting ${inherits}` : ', the base for every display'}.
            </span>
          </div>
        )}
        {isBranch(node) && (
          <div class="overrides" aria-label="Displays with styles">
            {DISPLAYS.map((d) => (
              <span class={{ on: !!node.styles[d.id] }} title={node.styles[d.id] ? `${Object.keys(node.styles[d.id]!).length} styles on ${d.label}` : `No styles on ${d.label}`}>
                {d.short}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }

  /** A shape's own fields: which shape, its geometry, then its paint. */
  private renderShape(leaf: Leaf) {
    const attrs = leaf.attrs ?? {};
    const set = (name: string, value: string) => {
      const next = { ...attrs };
      if (value.trim() === '') delete next[name];
      else next[name] = value.trim();
      updateLeaf(leaf.id, { attrs: next });
    };
    const geometry = shapeGeometry(leaf.value);
    const paint = leaf.value === 'stop' || leaf.value.startsWith('fe') ? [] : SHAPE_PAINT;
    const field = (name: string) => (
      <div class="field" key={`${leaf.id}:${name}`}>
        <label htmlFor={`shape-${name}`} title={name}>
          {ATTR_LABELS[name] ?? name}
        </label>
        {name === 'd' || name === 'points' ? (
          // `value`, not child text: child text only sets the default, which typing makes stale (undo, a peer's edit).
          <textarea id={`shape-${name}`} class="textarea mono" rows={3} value={attrs[name] ?? ''} onChange={(e) => set(name, (e.target as HTMLTextAreaElement).value)} />
        ) : (
          <input id={`shape-${name}`} class="input mono" value={attrs[name] ?? ''} list={SUGGEST[name] ? `tw-dl-${name}` : undefined} onChange={(e) => set(name, (e.target as HTMLInputElement).value)} />
        )}
      </div>
    );
    const shapes: string[] = SHAPES.includes(leaf.value as never) ? [...SHAPES] : [leaf.value, ...SHAPES];
    return (
      <section class="panel-section">
        <h3 class="panel-title">Shape leaf</h3>
        <div class="field" key={`${leaf.id}-shape`}>
          <label htmlFor="shape-kind">Shape</label>
          <select id="shape-kind" class="select" onChange={(e) => updateLeaf(leaf.id, { value: (e.target as HTMLSelectElement).value })}>
            {shapes.map((t) => (
              <option value={t} selected={t === leaf.value}>
                {t}
              </option>
            ))}
          </select>
        </div>
        {geometry.map(field)}
        {paint.length ? <h4 class="sub-title">Paint</h4> : null}
        {paint.map(field)}
        <p class="hint">Numbers are in the drawing’s viewBox units. Style shapes for each display through their group, with Fill and Stroke.</p>
      </section>
    );
  }

  private renderLeaf(leaf: Leaf) {
    if (leaf.type === 'shape') return this.renderShape(leaf);
    return (
      <section class="panel-section">
        <h3 class="panel-title">{leaf.type === 'image' ? 'Image leaf' : 'Text leaf'}</h3>
        {leaf.type === 'text' ? (
          <textarea
            key={leaf.id}
            class="textarea prose"
            aria-label="Text"
            rows={5}
            value={leaf.value}
            onChange={(e) => updateLeaf(leaf.id, { value: (e.target as HTMLTextAreaElement).value })}
          />
        ) : (
          [
            <div class="field" key={`${leaf.id}-src`}>
              <label htmlFor="leaf-src">Source</label>
              <input id="leaf-src" class="input mono" value={leaf.value} onChange={(e) => updateLeaf(leaf.id, { value: (e.target as HTMLInputElement).value })} />
            </div>,
            <div class="field" key={`${leaf.id}-alt`}>
              <label htmlFor="leaf-alt">Alt text</label>
              <input
                id="leaf-alt"
                class="input"
                value={leaf.attrs?.alt ?? ''}
                onChange={(e) => updateLeaf(leaf.id, { attrs: { ...leaf.attrs, alt: (e.target as HTMLInputElement).value } })}
              />
            </div>,
          ]
        )}
        <p class="hint">{leaf.type === 'text' ? 'Tip: double-click text in the canvas to edit it in place.' : 'Images are leaves: style them through their parent branch.'}</p>
      </section>
    );
  }

  private renderBranchBasics(branch: Branch, isRoot: boolean) {
    return (
      <section class="panel-section">
        <h3 class="panel-title">Branch</h3>
        <div class="field" key={`${branch.id}-name`}>
          <label htmlFor="b-name">Name</label>
          <input id="b-name" class="input" value={branch.name ?? ''} placeholder={nodeLabel(branch)} onChange={(e) => updateBranch(branch.id, { name: (e.target as HTMLInputElement).value.trim() })} />
        </div>
        {!isRoot && (
          <div class="field" key={`${branch.id}-tag`}>
            <label htmlFor="b-tag">Tag</label>
            <input
              id="b-tag"
              class="input mono"
              value={branch.tag}
              list={this.inSvg(branch) ? 'tw-dl-svg-tags' : 'tw-dl-tags'}
              onChange={(e) => {
                const input = e.target as HTMLInputElement;
                const tag = canonicalTag(input.value);
                if (/^[a-z][a-zA-Z0-9-]*$/.test(tag)) updateBranch(branch.id, { tag });
                else {
                  toast(`“${input.value}” isn't a valid tag name`, 'error');
                  input.value = branch.tag;
                }
              }}
            />
          </div>
        )}
      </section>
    );
  }

  private renderClasses(branch: Branch) {
    const add = () => {
      const names = this.newClass.split(/\s+/).map((c) => c.replace(/^\./, '')).filter(Boolean);
      if (names.length) updateBranch(branch.id, { classes: [...new Set([...branch.classes, ...names])] });
      this.newClass = '';
    };
    const extract = () => {
      const name = this.extractName.trim().replace(/^\./, '');
      if (!isClassName(name)) {
        toast('Class names start with a letter, and use letters, digits, - and _', 'error');
        return;
      }
      extractClass(branch.id, name);
      this.extractName = '';
    };
    const defined = new Set(kitClasses(allKits()));
    const hasStyles = Object.keys(branch.styles).length > 0;
    return (
      <section class="panel-section">
        <h3 class="panel-title">Classes</h3>
        {branch.classes.length ? (
          <div class="chips">
            {branch.classes.map((c) => {
              // Classes like `w-1/2` need escaping to make a valid selector.
              const selector = `.${CSS.escape(c)}`;
              const custom = findRule({ selector });
              const known = defined.has(c);
              return (
                <span class={{ chip: true, undefined: !known }} title={known ? undefined : `No kit defines .${c} yet`}>
                  {custom ? (
                    <button class="chip-link" title={`Edit ${selector} in the Classes tab`} onClick={() => showRule(custom.rule.id)}>
                      {c}
                    </button>
                  ) : known ? (
                    c
                  ) : (
                    <button class="chip-link" title={`Create ${selector} in the Classes tab`} onClick={() => addRule(selector)}>
                      {c}
                    </button>
                  )}
                  <button aria-label={`Remove class ${c}`} onClick={() => updateBranch(branch.id, { classes: branch.classes.filter((x) => x !== c) })}>
                    ×
                  </button>
                </span>
              );
            })}
          </div>
        ) : null}
        <div class="row">
          <input
            class="input mono grow"
            placeholder="Add a class…"
            aria-label="Add class"
            list="tw-dl-classes"
            value={this.newClass}
            onInput={(e) => (this.newClass = (e.target as HTMLInputElement).value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
          />
          <button class="btn small" onClick={add} disabled={!this.newClass.trim()}>
            Add
          </button>
        </div>
        {hasStyles ? (
          <details class="advanced">
            <summary class="hint">Save styles as class</summary>
            <div class="row">
              <input
                class="input mono grow"
                placeholder="class-name"
                aria-label="New class name"
                value={this.extractName}
                onInput={(e) => (this.extractName = (e.target as HTMLInputElement).value)}
                onKeyDown={(e) => e.key === 'Enter' && extract()}
              />
              <button class="btn small" onClick={extract} disabled={!this.extractName.trim()}>
                Save
              </button>
            </div>
            <p class="hint">Moves this branch’s styles, on every display, into a new class you can reuse, and gives the branch that class.</p>
          </details>
        ) : null}
        {branch.classes.some((c) => !defined.has(c)) ? <p class="hint">Dashed classes aren’t defined by any kit yet: click one to create it.</p> : null}
      </section>
    );
  }

  private renderLayout(branch: Branch) {
    const display = state.display as DisplayId;
    const effective = resolveStyles(branch.styles, display);
    const mode = effective.display ?? '';
    const isGrid = mode.includes('grid');
    const isFlex = mode.includes('flex');
    return (
      <details class="group" open>
        <summary>Layout</summary>
        <div class="group-body">
          <div class="row wrap" style={{ marginBottom: '8px' }}>
            <div class="segmented" role="group" aria-label="Layout mode">
              {[
                ['block', 'Block'],
                ['flex', 'Flex'],
                ['grid', 'Grid'],
                ['none', 'Hidden'],
              ].map(([value, label]) => (
                <button aria-pressed={String(mode === value || (value === 'block' && !mode))} onClick={() => setStyleValue(branch.id, 'display', value)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          {this.styleField(branch, 'display', 'Display')}
          {isGrid && [
            this.renderLayoutPicker(branch, effective, !effective['grid-template-columns']),
            this.renderColumns(branch, effective),
            this.renderAreas(branch, effective),
            this.renderGap(branch, effective),
            this.renderSmallScreens(branch),
            this.styleField(branch, 'justify-items', 'Justify items'),
            this.styleField(branch, 'align-items', 'Align items'),
            <details class="advanced">
              <summary>Advanced grid CSS</summary>
              {this.styleField(branch, 'grid-template-columns', 'Columns')}
              {this.styleField(branch, 'grid-template-areas', 'Areas')}
              {this.styleField(branch, 'grid-template-rows', 'Rows')}
              {this.styleField(branch, 'grid-auto-flow', 'Flow')}
            </details>,
          ]}
          {isFlex && [
            this.styleField(branch, 'flex-direction', 'Direction', { options: SUGGEST['flex-direction'] }),
            this.styleField(branch, 'flex-wrap', 'Wrap', { options: SUGGEST['flex-wrap'] }),
            this.styleField(branch, 'justify-content', 'Justify'),
            this.styleField(branch, 'align-items', 'Align'),
            this.renderGap(branch, effective),
          ]}
          {!isGrid && !isFlex && mode !== 'none' ? this.renderLayoutPicker(branch, effective, false, 'Start from a grid layout') : null}
        </div>
      </details>
    );
  }

  private renderPlacement(branch: Branch) {
    const parent = parentOf(branch.id);
    if (!parent) return null;
    const mode = resolveStyles(parent.styles, state.display as DisplayId).display ?? '';
    if (!mode.includes('grid') && !mode.includes('flex')) return null;
    return (
      <details class="group" open>
        <summary>In parent {mode.includes('grid') ? 'grid' : 'flex'}</summary>
        <div class="group-body">
          {mode.includes('grid')
            ? this.renderGridPlacement(branch, parent)
            : [
                this.styleField(branch, 'flex', 'Flex', { placeholder: '0 1 auto' }),
                this.styleField(branch, 'align-self', 'Align self'),
                this.styleField(branch, 'order', 'Order'),
              ]}
        </div>
      </details>
    );
  }

  /** Write a grid value; the default (`null`) still overrides an inherited value with `auto`. */
  private setGridValue(branch: Branch, prop: string, value: string | null) {
    const inherited = inheritedStyles(branch.styles, state.display as DisplayId)[prop];
    setStyleValue(branch.id, prop, value ?? (inherited && inherited !== 'auto' ? 'auto' : null));
  }

  /** Columns as a list of plain choices, with a proportional preview. */
  private renderColumns(branch: Branch, effective: StyleMap) {
    const display = state.display as DisplayId;
    const template = effective['grid-template-columns'];
    const own = branch.styles[display]?.['grid-template-columns'];
    const inherited = inheritedStyles(branch.styles, display)['grid-template-columns'];
    const auto = parseAutoColumns(template);
    const tracks = auto ? null : parseTracks(template);
    const set = (value: string, removed?: number) => this.setColumns(branch, effective, value, removed);
    const setTracks = (next: GridTrack[], removed?: number) => set(formatTracks(next), removed);
    const count = tracks ? tracks.length : countTracks(template);
    const equal = tracks?.every((t) => t.kind === 'share' && t.value === 1) ?? false;
    return (
      <div class="grid-columns" key={`${branch.id}:${display}:columns`}>
        <div class="grid-columns-head">
          <span class={{ 'grid-label': true, overridden: !!own }}>Columns</span>
          <div class="segmented" role="group" aria-label="How columns are set">
            <button aria-pressed={String(!auto)} title="A set number of columns" onClick={() => auto && setTracks([1, 2, 3].map(() => ({ kind: 'share', value: 1 })))}>
              Set number
            </button>
            <button aria-pressed={String(!!auto)} title="As many columns as fit; they wrap onto new rows on smaller screens" onClick={() => !auto && set(formatAutoColumns({ minWidth: '220px' }))}>
              Wrap to fit
            </button>
          </div>
        </div>
        {auto ? (
          [
            <div class="field">
              <label htmlFor="grid-min-width">Min width</label>
              <input
                id="grid-min-width"
                class="input mono"
                value={auto.minWidth}
                onChange={(e) => {
                  const minWidth = (e.target as HTMLInputElement).value.trim();
                  if (minWidth) set(formatAutoColumns({ minWidth }));
                }}
              />
              <span />
            </div>,
            <p class="hint">Fits as many columns as it can, each at least this wide. Extra boxes wrap onto new rows as the screen narrows.</p>,
          ]
        ) : (
          [
            <div class="row wrap grid-quick">
              <span class="grid-sub">Equal</span>
              <div class="segmented" role="group" aria-label="Equal columns">
                {[1, 2, 3, 4, 6].map((n) => (
                  <button aria-pressed={String(equal && count === n)} onClick={() => set(n === 1 ? 'minmax(0, 1fr)' : equalColumns(n))}>
                    {n}
                  </button>
                ))}
              </div>
            </div>,
            tracks ? (
              [
                tracks.length ? this.renderColumnPreview(tracks, getDisplay(display).width) : null,
                <ol class="tracks">
                  {tracks.map((track, i) => this.renderTrack(track, i, tracks, setTracks))}
                </ol>,
                <div class="row">
                  <button class="btn small" onClick={() => setTracks([...tracks, { kind: 'share', value: 1 }])}>
                    <Icon name="plus" /> Add column
                  </button>
                </div>,
              ]
            ) : (
              <p class="hint">These columns use a custom CSS pattern. Edit it under Advanced, or pick a number above to start over.</p>
            ),
          ]
        )}
        {own && inherited && display !== 'lg' ? (
          <button class="link-btn" onClick={() => setStyleValue(branch.id, 'grid-template-columns', null)}>
            Use the same columns as {getDisplay(getDisplay(display).inherits.slice(-1)[0] ?? 'lg').label}
          </button>
        ) : !own && inherited ? (
          <p class="hint">Same as {getDisplay(getDisplay(display).inherits.slice(-1)[0] ?? 'lg').label}. Changes here apply to {getDisplay(display).label} only.</p>
        ) : null}
      </div>
    );
  }

  private renderTrack(track: GridTrack, index: number, tracks: GridTrack[], setTracks: (next: GridTrack[], removed?: number) => void) {
    const replace = (next: GridTrack) => setTracks(tracks.map((t, i) => (i === index ? next : t)));
    const changeKind = (kind: GridTrack['kind']) => {
      if (kind === 'share') replace({ kind, value: 1 });
      else if (kind === 'fixed') replace({ kind, value: '240px' });
      else if (kind === 'fit') replace({ kind });
      else replace({ kind, value: track.kind === 'custom' ? track.value : formatTracks([track]) });
    };
    return (
      <li class="track" key={`track-${index}`}>
        <span class="track-num" aria-hidden="true">
          {index + 1}
        </span>
        <select class="select" aria-label={`Column ${index + 1} sizing`} onChange={(e) => changeKind((e.target as HTMLSelectElement).value as GridTrack['kind'])}>
          {(
            [
              ['share', 'Share of space'],
              ['fixed', 'Fixed width'],
              ['fit', 'Fit content'],
              ['custom', 'Custom CSS'],
            ] as const
          ).map(([kind, label]) => (
            <option value={kind} selected={track.kind === kind}>
              {label}
            </option>
          ))}
        </select>
        {track.kind === 'share' ? (
          <input
            class="input"
            type="number"
            min="0.25"
            step="0.25"
            value={String(track.value)}
            aria-label={`Column ${index + 1} shares`}
            title="How many shares of the free space this column gets"
            onChange={(e) => {
              const value = Number((e.target as HTMLInputElement).value);
              if (value > 0) replace({ kind: 'share', value });
            }}
          />
        ) : track.kind === 'fit' ? (
          <span class="track-fit">auto</span>
        ) : (
          <input
            class="input mono"
            value={track.value}
            aria-label={`Column ${index + 1} width`}
            onChange={(e) => {
              const value = (e.target as HTMLInputElement).value.trim();
              if (value) replace({ kind: track.kind, value });
            }}
          />
        )}
        <button class="icon-btn" title="Remove column" aria-label={`Remove column ${index + 1}`} disabled={tracks.length <= 1} onClick={() => setTracks(tracks.filter((_, i) => i !== index), index)}>
          <Icon name="x" />
        </button>
      </li>
    );
  }

  /** A bar showing how wide each column is on the current display. */
  private renderColumnPreview(tracks: GridTrack[], width: number) {
    const px = (len: string): number | null => {
      const m = /^([\d.]+)(px|rem|em|%|vw)$/.exec(len);
      if (!m) return null;
      const n = Number(m[1]);
      return m[2] === 'px' ? n : m[2] === '%' || m[2] === 'vw' ? (n / 100) * width : n * 16;
    };
    const fixed = tracks.map((t) => (t.kind === 'fixed' ? px(t.value) : t.kind === 'fit' ? 120 : null));
    const shares = tracks.map((t, i) => (fixed[i] !== null ? 0 : t.kind === 'share' ? t.value : 1));
    const free = Math.max(0, width - fixed.reduce<number>((a, b) => a + (b ?? 0), 0));
    const totalShares = shares.reduce((a, b) => a + b, 0) || 1;
    const sizes = tracks.map((_, i) => fixed[i] ?? (shares[i] / totalShares) * free);
    const total = sizes.reduce((a, b) => a + b, 0) || 1;
    return (
      <div class="grid-preview" aria-hidden="true">
        {tracks.map((t, i) => (
          <span style={{ flexGrow: String(sizes[i] / total), flexBasis: '0' }} title={trackLabel(t)}>
            {trackLabel(t)}
          </span>
        ))}
      </div>
    );
  }

  /** Span and start controls for a branch inside a grid. */
  private renderGridPlacement(branch: Branch, parent: Branch) {
    const display = state.display as DisplayId;
    const parentStyles = resolveStyles(parent.styles, display);
    const own = resolveStyles(branch.styles, display);
    const tracks = parseTracks(parentStyles['grid-template-columns']);
    const count = tracks?.length ?? 0;
    const col = parseSpan(own['grid-column']);
    const row = parseSpan(own['grid-row']);
    const setCol = (next: GridSpan) => this.setGridValue(branch, 'grid-column', formatSpan(next));
    const setRow = (next: GridSpan) => this.setGridValue(branch, 'grid-row', formatSpan(next));
    const spans = Array.from({ length: Math.min(Math.max(count, 3), 6) }, (_, i) => i + 1);
    const names = areaNames(parseAreas(parentStyles['grid-template-areas']) ?? []);
    const area = own['grid-area'] && names.includes(own['grid-area']) ? own['grid-area'] : '';
    const areaField = names.length ? (
      <div class="field" key={`${branch.id}:${display}:area`}>
        <label htmlFor="grid-area" title="grid-area" class={{ overridden: !!branch.styles[display]?.['grid-area'] }}>
          Area
        </label>
        <select
          id="grid-area"
          class="select"
          onChange={(e) => {
            const v = (e.target as HTMLSelectElement).value;
            const inherited = inheritedStyles(branch.styles, display)['grid-area'];
            setStyleValues(branch.id, { 'grid-area': v || (inherited && inherited !== 'auto' ? 'auto' : null), 'grid-column': null, 'grid-row': null });
          }}
        >
          <option value="" selected={!area}>
            None: next free spot
          </option>
          {names.map((n) => (
            <option value={n} selected={area === n}>
              {n}
            </option>
          ))}
        </select>
        <span />
      </div>
    ) : null;
    if (area) {
      return [
        areaField,
        <p class="hint">Sits in the “{area}” area of {nodeLabel(parent)}. Paint the area bigger or smaller there, or pick None to size this box by columns.</p>,
        this.styleField(branch, 'justify-self', 'Justify self'),
        this.styleField(branch, 'align-self', 'Align self'),
        <details class="advanced">
          <summary>Advanced grid CSS</summary>
          {this.styleField(branch, 'grid-area', 'Area')}
        </details>,
      ];
    }
    return [
      areaField,
      col ? (
        [
          <div class="field" key={`${branch.id}:${display}:wide`}>
            <label title="grid-column">Width</label>
            <div class="segmented" role="group" aria-label="Columns wide">
              {spans.map((n) => (
                <button aria-pressed={String(!col.full && col.span === n)} title={`${n} ${n === 1 ? 'column' : 'columns'} wide`} onClick={() => setCol({ start: col.start, span: n, full: false })}>
                  {n}
                </button>
              ))}
              <button aria-pressed={String(col.full)} title="Stretch across the whole row" onClick={() => setCol({ start: 1, span: 1, full: true })}>
                Full
              </button>
            </div>
            <span />
          </div>,
          count > 1 && !col.full ? (
            <div class="field" key={`${branch.id}:${display}:start`}>
              <label htmlFor="grid-start">Start in</label>
              <select
                id="grid-start"
                class="select"
                onChange={(e) => {
                  const v = (e.target as HTMLSelectElement).value;
                  setCol({ start: v ? Number(v) : null, span: col.span, full: false });
                }}
              >
                <option value="" selected={col.start === null}>
                  Next free spot
                </option>
                {Array.from({ length: count }, (_, i) => (
                  <option value={String(i + 1)} selected={col.start === i + 1}>
                    Column {i + 1}
                  </option>
                ))}
              </select>
              <span />
            </div>
          ) : null,
        ]
      ) : (
        <p class="hint">Placed with custom CSS ({own['grid-column']}). Change it under Advanced.</p>
      ),
      row ? (
        <div class="field" key={`${branch.id}:${display}:tall`}>
          <label title="grid-row">Height</label>
          <div class="segmented" role="group" aria-label="Rows tall">
            {[1, 2, 3].map((n) => (
              <button aria-pressed={String(!row.full && row.span === n)} title={`${n} ${n === 1 ? 'row' : 'rows'} tall`} onClick={() => setRow({ start: row.start, span: n, full: false })}>
                {n} {n === 1 ? 'row' : 'rows'}
              </button>
            ))}
          </div>
          <span />
        </div>
      ) : null,
      this.styleField(branch, 'justify-self', 'Justify self'),
      this.styleField(branch, 'align-self', 'Align self'),
      <p class="hint">Tip: drag the handle on the right edge of the selected box in the canvas to change how many columns it covers.</p>,
      <details class="advanced">
        <summary>Advanced grid CSS</summary>
        {this.styleField(branch, 'grid-column', 'Column')}
        {this.styleField(branch, 'grid-row', 'Row')}
        {this.styleField(branch, 'grid-area', 'Area')}
      </details>,
    ];
  }

  /**
   * Write new columns. Named areas follow along: a removed column takes its cells with it,
   * and added columns stretch the areas on the right edge, so the areas stay valid.
   */
  private setColumns(branch: Branch, effective: StyleMap, value: string, removed?: number) {
    const areas = parseAreas(effective['grid-template-areas']);
    const count = parseTracks(value)?.length ?? 0;
    if (!areas?.length || !count || areas[0].length === count) {
      setStyleValue(branch.id, 'grid-template-columns', value);
      return;
    }
    const trimmed = removed !== undefined ? removeAreaColumn(areas, removed) : areas;
    setStyleValues(branch.id, { 'grid-template-columns': value, 'grid-template-areas': formatAreas(resizeAreas(trimmed, trimmed.length, count)) });
  }

  /** Pictures of ready-made grids; picking one sets columns, areas and boxes. */
  private renderLayoutPicker(branch: Branch, effective: StyleMap, open: boolean, title = 'Layouts') {
    const current = matchGridLayout(effective);
    return (
      <details class="advanced layouts" open={open} key={`${branch.id}:layouts:${title}`}>
        <summary>{current ? `${title} · ${current.label}` : title}</summary>
        <div class="layout-picker" role="group" aria-label="Grid layouts">
          {GRID_LAYOUTS.map((l) => (
            <button class="layout-thumb" aria-pressed={String(current?.id === l.id)} title={l.hint} onClick={() => applyLayout(branch.id, l.id)}>
              <span
                class="layout-pic"
                aria-hidden="true"
                style={{ gridTemplateColumns: l.picture.map((n) => `${n}fr`).join(' '), gridTemplateAreas: l.areas ? formatAreas(l.areas) : '' }}
              >
                {l.areas
                  ? areaNames(l.areas).map((n) => <i class={{ main: n === 'main' || n === 'large' || n === 'hero' }} style={{ gridArea: n }} />)
                  : Array.from({ length: l.id === 'cards' ? 6 : (l.boxes ?? 1) }, () => <i />)}
              </span>
              <span class="layout-name">{l.label}</span>
            </button>
          ))}
        </div>
        <p class="hint">Applies to {getDisplay(state.display as DisplayId).label}. Boxes are added for any area that has no child yet.</p>
      </details>
    );
  }

  /** Paint named areas onto the grid's cells, and choose which box sits in each. */
  private renderAreas(branch: Branch, effective: StyleMap) {
    const display = state.display as DisplayId;
    const template = effective['grid-template-columns'];
    const auto = parseAutoColumns(template);
    const cols = parseTracks(template)?.length || countTracks(template) || 1;
    const parsed = parseAreas(effective['grid-template-areas']);
    const own = branch.styles[display]?.['grid-template-areas'];
    const has = !!parsed?.length;
    const names = areaNames(parsed ?? []);
    let body;
    if (auto) {
      body = <p class="hint">Named areas need a set number of columns. Choose “Set number” under Columns to use them.</p>;
    } else if (!parsed) {
      body = [
        <p class="hint">These areas use CSS the painter can’t read. Edit them under Advanced, or start over.</p>,
        <button class="btn small" onClick={() => gridAreasEdit(branch.id, 'clear')}>
          Start over
        </button>,
      ];
    } else if (!has) {
      body = [
        <p class="hint">Name parts of the grid, like header or sidebar, then paint where each one goes. Boxes are placed by area, so each display can move them around.</p>,
        <button class="btn small" onClick={() => gridAreasEdit(branch.id, 'start')}>
          <Icon name="plus" /> Add an area for each box
        </button>,
      ];
    } else {
      body = this.renderAreaPainter(branch, parsed, cols, names);
    }
    return (
      <details class="advanced areas" open={has} key={`${branch.id}:${display}:areas`}>
        <summary class={{ overridden: !!own }}>Named areas{names.length ? ` · ${names.length}` : ''}</summary>
        {body}
        {own && has && display !== 'lg' ? (
          <button class="link-btn" onClick={() => setStyleValue(branch.id, 'grid-template-areas', null)}>
            Use the same areas as {getDisplay(getDisplay(display).inherits.slice(-1)[0] ?? 'lg').label}
          </button>
        ) : null}
      </details>
    );
  }

  private renderAreaPainter(branch: Branch, parsed: GridAreas, cols: number, names: string[]) {
    const areas = parsed[0].length === cols ? parsed : resizeAreas(parsed, parsed.length, cols);
    const brush = this.brush === EMPTY_AREA || isAreaName(this.brush) ? this.brush : (names[0] ?? EMPTY_AREA);
    const shown = this.paintFrom && this.paintTo ? paintAreas(areas, this.paintFrom, this.paintTo, brush) : areas;
    const broken = brokenAreas(shown);
    const commit = (next: GridAreas) => setStyleValue(branch.id, 'grid-template-areas', formatAreas(next));
    this.endPaint = this.paintFrom
      ? () => {
          const from = this.paintFrom;
          const to = this.paintTo;
          this.paintFrom = this.paintTo = null;
          if (from && to) commit(paintAreas(areas, from, to, brush));
        }
      : null;
    const brushes = names.includes(brush) || brush === EMPTY_AREA ? names : [...names, brush];
    const children = branch.children.filter(isBranch);
    const display = state.display as DisplayId;
    const filled = new Set(children.map((c) => resolveStyles(c.styles, display)['grid-area']));
    const addArea = () => {
      const name = this.newArea.trim();
      if (!isAreaName(name)) {
        toast('Area names start with a letter and use letters, numbers, - or _.', 'error');
        return;
      }
      this.brush = name;
      this.newArea = '';
    };
    return [
      <div class="area-brushes" role="group" aria-label="Paint with">
        {brushes.map((n) => (
          <button class="area-chip" aria-pressed={String(brush === n)} style={{ '--area': areaColor(n, names) }} onClick={() => (this.brush = n)}>
            {n}
          </button>
        ))}
        <button class="area-chip empty" aria-pressed={String(brush === EMPTY_AREA)} title="Paint cells back to empty" onClick={() => (this.brush = EMPTY_AREA)}>
          Empty
        </button>
      </div>,
      <form
        class="row area-new"
        onSubmit={(e) => {
          e.preventDefault();
          addArea();
        }}
      >
        <input class="input mono" placeholder="new-area" aria-label="New area name" value={this.newArea} onInput={(e) => (this.newArea = (e.target as HTMLInputElement).value)} />
        <button class="btn small" type="submit" disabled={!this.newArea.trim()}>
          Paint new
        </button>
      </form>,
      <div class="area-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {shown.map((row, r) =>
          row.map((cell, c) => {
            const b = cell === EMPTY_AREA ? null : areaBounds(shown, cell);
            const first = b && b.top === r && b.left === c;
            return (
              <button
                class={{ 'area-cell': true, empty: cell === EMPTY_AREA }}
                style={cell === EMPTY_AREA ? {} : { '--area': areaColor(cell, names) }}
                aria-label={`Row ${r + 1}, column ${c + 1}: ${cell === EMPTY_AREA ? 'empty' : cell}. Paint with ${brush === EMPTY_AREA ? 'empty' : brush}`}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  (e.target as Element).releasePointerCapture?.(e.pointerId);
                  this.paintFrom = [r, c];
                  this.paintTo = [r, c];
                }}
                onPointerEnter={() => {
                  if (this.paintFrom) this.paintTo = [r, c];
                }}
                onClick={(e) => {
                  // Keyboard presses paint one cell; pointer drags commit on release.
                  if ((e as MouseEvent).detail === 0) commit(paintAreas(areas, [r, c], [r, c], brush));
                }}
              >
                {first ? cell : ''}
              </button>
            );
          }),
        )}
      </div>,
      <div class="row wrap area-rows">
        <button class="btn small" onClick={() => commit(resizeAreas(areas, areas.length + 1, cols))}>
          <Icon name="plus" /> Row
        </button>
        <button class="btn small" disabled={areas.length <= 1} onClick={() => commit(removeAreaRow(areas, areas.length - 1))}>
          − Row
        </button>
        <span class="grow" />
        <button class="link-btn" onClick={() => gridAreasEdit(branch.id, 'clear')}>
          Remove areas
        </button>
      </div>,
      <p class="hint">Drag across cells to paint a rectangle.</p>,
      broken.length ? (
        <p class="hint warn">
          {broken.map((n) => `“${n}”`).join(', ')} {broken.length === 1 ? 'isn’t a rectangle' : 'aren’t rectangles'}, so browsers ignore these areas until {broken.length === 1 ? 'it is' : 'they are'}.
        </p>
      ) : null,
      names.some((n) => !filled.has(n)) ? (
        <p class="hint">
          No box in {names.filter((n) => !filled.has(n)).map((n) => `“${n}”`).join(', ')} yet. Select a box inside this grid and pick its Area.
        </p>
      ) : null,
    ];
  }

  /** Gap in words, with the exact value still editable. */
  private renderGap(branch: Branch, effective: StyleMap) {
    const display = state.display as DisplayId;
    const preset = gapPreset(effective.gap);
    const own = branch.styles[display]?.gap;
    return [
      <div class="grid-columns-head gap-head" key={`${branch.id}:${display}:gap-presets`}>
        <span class={{ 'grid-label': true, overridden: !!own }}>Gap</span>
        <div class="segmented" role="group" aria-label="Gap between boxes">
          {GAP_PRESETS.map((g) => (
            <button aria-pressed={String(preset?.id === g.id)} title={`${g.label} gap (${g.value})`} onClick={() => setStyleValue(branch.id, 'gap', g.value)}>
              {g.label}
            </button>
          ))}
        </div>
      </div>,
      this.styleField(branch, 'gap', 'Exact gap'),
    ];
  }

  /** What the grid does on each display narrower than desktop. */
  private renderSmallScreens(branch: Branch) {
    const current = state.display as DisplayId;
    const options: [string, string, SmallScreenChoice][] = [
      ['keep', '', { kind: 'keep' }],
      ['stack', 'Stack (one column)', { kind: 'stack' }],
      ['2', '2 columns', { kind: 'columns', count: 2 }],
      ['3', '3 columns', { kind: 'columns', count: 3 }],
    ];
    const keyOf = (c: SmallScreenChoice) => (c.kind === 'columns' ? String(c.count) : c.kind);
    return (
      <div class="small-screens" key={`${branch.id}:small-screens`}>
        <span class="grid-label">On smaller screens</span>
        {smallerDisplays().map((d) => {
          const choice = readSmallScreen(branch, d);
          const key = keyOf(choice);
          const known = options.some(([k]) => k === key);
          return (
            <div class={{ field: true, overridden: choice.kind !== 'keep', current: d === current }}>
              <label htmlFor={`small-${d}`} title={getDisplay(d).media ?? ''}>
                {getDisplay(d).label}
              </label>
              <select
                id={`small-${d}`}
                class="select"
                onChange={(e) => {
                  const v = (e.target as HTMLSelectElement).value;
                  if (v === 'custom') {
                    setDisplay(d);
                    toast(`Showing ${getDisplay(d).label}: change the columns or areas here and they apply to it only.`);
                    return;
                  }
                  const picked = options.find(([k]) => k === v);
                  if (picked) setSmallScreen(branch.id, d, picked[2]);
                }}
              >
                {options.map(([k, label]) => (
                  <option value={k} selected={key === k}>
                    {label || keepLabel(d)}
                  </option>
                ))}
                <option value="custom" selected={!known || key === 'custom'}>
                  {known ? 'Custom…' : 'Custom (set on this display)'}
                </option>
              </select>
              <button class="icon-btn" title={`Show ${getDisplay(d).label}`} aria-label={`Show ${getDisplay(d).label}`} disabled={d === current} onClick={() => setDisplay(d)}>
                <Icon name="eye" />
              </button>
            </div>
          );
        })}
        <p class="hint">Stacking or fewer columns also re-flows named areas and pulls wide boxes back inside the grid.</p>
      </div>
    );
  }

  private renderTable(branch: Branch) {
    if (branch.tag !== 'table') return null;
    const { rows, columns } = tableSize(branch);
    return (
      <section class="panel-section">
        <h3 class="panel-title">
          Table <span>{rows} × {columns}</span>
        </h3>
        <div class="row wrap">
          <button class="btn small" onClick={() => tableEdit(branch.id, 'add-row')}>
            + Row
          </button>
          <button class="btn small" disabled={rows <= 1} onClick={() => tableEdit(branch.id, 'remove-row', rows - 1)}>
            − Row
          </button>
          <button class="btn small" onClick={() => tableEdit(branch.id, 'add-column')}>
            + Column
          </button>
          <button class="btn small" disabled={columns <= 1} onClick={() => tableEdit(branch.id, 'remove-column', columns - 1)}>
            − Column
          </button>
        </div>
      </section>
    );
  }

  private renderDeclarations(branch: Branch) {
    const display = state.display as DisplayId;
    const own = branch.styles[display] ?? {};
    const entries = Object.entries(own);
    const add = () => {
      const prop = this.newDecl.prop.trim();
      if (prop && this.newDecl.value.trim()) setStyleValue(branch.id, prop, this.newDecl.value);
      this.newDecl = { prop: '', value: '' };
    };
    return (
      <details class="group" open={entries.length > 0}>
        <summary>
          All styles on {getDisplay(display).short}
          {entries.length ? <span class="count">{entries.length}</span> : null}
        </summary>
        <div class="group-body">
          {entries.map(([prop, value]) => (
            <div class="kv" key={`${branch.id}:${display}:decl:${prop}`}>
              <input class="input mono" value={prop} aria-label="Property" readOnly />
              <input class="input mono" value={value} aria-label={`${prop} value`} onChange={(e) => setStyleValue(branch.id, prop, (e.target as HTMLInputElement).value || null)} />
              <button class="icon-btn danger" aria-label={`Remove ${prop}`} onClick={() => setStyleValue(branch.id, prop, null)}>
                <Icon name="x" />
              </button>
            </div>
          ))}
          <div class="kv">
            <input class="input mono" placeholder="property" aria-label="New property" value={this.newDecl.prop} onInput={(e) => (this.newDecl = { ...this.newDecl, prop: (e.target as HTMLInputElement).value })} />
            <input
              class="input mono"
              placeholder="value"
              aria-label="New value"
              value={this.newDecl.value}
              onInput={(e) => (this.newDecl = { ...this.newDecl, value: (e.target as HTMLInputElement).value })}
              onKeyDown={(e) => e.key === 'Enter' && add()}
            />
            <button class="icon-btn" aria-label="Add style" onClick={add}>
              <Icon name="plus" />
            </button>
          </div>
        </div>
      </details>
    );
  }

  /** Where a matched rule comes from: its kit (with line), imported file, or Tree Weaver itself. */
  private renderSource(rule: MatchedRule) {
    const { source } = rule;
    const line = rule.line ? <span class="style-line">:{rule.line}</span> : null;
    const external = source.href && /^https?:\/\//i.test(source.href) ? (
      <a class="style-href" href={source.href} target="_blank" rel="noopener noreferrer" title={source.href} aria-label={`Open ${describeHref(source.href)}`}>
        <Icon name="link" />
      </a>
    ) : null;
    const custom = source.kind === 'kit' && source.kitId ? findRule({ selector: rule.selector }, source.kitId) : null;
    const kit = (label: string) =>
      source.kitId ? (
        <button
          class="style-kit"
          title={custom ? 'Edit this rule in the Classes tab' : 'Show this kit in the Kits tab'}
          onClick={() => (custom ? showRule(custom.rule.id) : showKit(source.kitId!))}
        >
          {label}
        </button>
      ) : (
        <span>{label}</span>
      );
    if (source.kind === 'import') {
      return (
        <span class="style-source" title={source.href}>
          {source.label}
          {line}
          {external} <span class="style-via">via</span> {kit(source.via?.[0] ?? '')}
        </span>
      );
    }
    if (source.kind === 'kit') {
      return (
        <span class="style-source" title={source.href ?? undefined}>
          {kit(source.label)}
          {line}
          {external}
        </span>
      );
    }
    return <span class="style-source">{source.kind === 'tree' ? 'Set in Tree Weaver' : source.label}</span>;
  }

  private renderStyleGroup(group: StyleGroup, index: number, filter: string) {
    const tree = currentTree();
    const rules = group.rules
      .map((rule) => ({ rule, decls: rule.declarations.filter((d) => !filter || d.property.includes(filter) || d.value.toLowerCase().includes(filter)) }))
      .filter(({ decls }) => decls.length);
    if (!rules.length) return index === 0 && !filter ? <p class="hint">No stylesheet rules match this element.</p> : null;
    let heading: string | null = null;
    if (index > 0) {
      const id = group.element.getAttribute('data-tw');
      const node = id && tree ? findNode(tree.root, id) : null;
      heading = `Inherited from ${node ? nodeLabel(node) : group.element.tagName.toLowerCase()}`;
    }
    return [
      heading ? <div class="style-inherited">{heading}</div> : null,
      rules.map(({ rule, decls }) => (
        <div class="style-rule">
          <div class="style-rule-head">
            {rule.source.kind === 'tree' ? <span class="style-selector">Inspector styles</span> : <code class="style-selector">{rule.selector}</code>}
            {this.renderSource(rule)}
          </div>
          {rule.conditions.length ? <div class="style-cond">{rule.conditions.join(' · ')}</div> : null}
          <ul class="style-decls">
            {decls.map((d) => (
              <li class={{ overridden: !!d.overridden }} title={d.overridden ? 'Overridden by a stronger rule' : undefined}>
                <span class="style-prop">{d.property}</span>: <span class="style-value">{d.value}</span>
                {d.important ? <span class="style-important"> !important</span> : null};
              </li>
            ))}
          </ul>
        </div>
      )),
    ];
  }

  /** Every stylesheet rule that styles the node in the canvas, with where it came from. Only read while open. */
  private renderMatchedStyles(node: Branch | Leaf) {
    const el = this.stylesOpen ? canvasElement(node.id) : null;
    const matched = el ? matchStyles(el, allKits()) : null;
    const filter = this.styleFilter.trim().toLowerCase();
    const own = matched?.groups[0]?.rules.length ?? 0;
    return (
      // Reading canvasVersion refreshes the section when the canvas's stylesheets, markup or width change.
      <details class="group" data-canvas-version={state.canvasVersion} open={this.stylesOpen} onToggle={(e) => (this.stylesOpen = (e.target as HTMLDetailsElement).open)}>
        <summary>
          Matched styles
          {own ? <span class="count">{own}</span> : null}
        </summary>
        {this.stylesOpen ? (
          <div class="group-body">
            <p class="hint">
              Rules from your kits and stylesheets that style this {isBranch(node) ? 'branch' : 'leaf'} on {getDisplay(state.display as DisplayId).label}, strongest first. Struck-out values
              are overridden.
            </p>
            <input
              class="input"
              type="search"
              placeholder="Filter properties"
              aria-label="Filter matched styles"
              value={this.styleFilter}
              onInput={(e) => (this.styleFilter = (e.target as HTMLInputElement).value)}
            />
            {matched ? (
              <div class="style-rules">
                {matched.groups.map((g, i) => this.renderStyleGroup(g, i, filter))}
                {matched.unreadable.length ? (
                  <div class="style-unreadable">
                    <p class="hint">These stylesheets still apply, but their servers don’t let the editor read their rules:</p>
                    <ul>
                      {matched.unreadable.map((u) => (
                        <li>
                          <a href={u.href} target="_blank" rel="noopener noreferrer" title={u.href}>
                            {describeHref(u.href)}
                          </a>
                          {u.source.kind === 'import' && u.source.via?.length ? <span class="style-via"> via {u.source.via[0]}</span> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : (
              <p class="hint">The canvas is still loading.</p>
            )}
          </div>
        ) : null}
      </details>
    );
  }

  private renderAttributes(node: Branch | Leaf, hidden: readonly string[] = []) {
    const own: Record<string, string> = node.attrs ?? {};
    const entries = Object.entries(own).filter(([name]) => !hidden.includes(name));
    const set = (name: string, value: string | null) => {
      const attrs = { ...own };
      if (value === null) delete attrs[name];
      else attrs[name] = value;
      if (isBranch(node)) updateBranch(node.id, { attrs });
      else updateLeaf(node.id, { attrs });
    };
    const add = () => {
      const name = this.newAttr.name.trim();
      if (!name) return;
      // The same rule the canvas and exports use: a name they would drop isn't stored either.
      if (!isSafeAttr(name, this.newAttr.value) || (name.toLowerCase() === 'class' && isBranch(node))) {
        toast(/^(class|style)$/i.test(name) ? `Set ${name.toLowerCase()} in the Classes or Styles section instead` : `“${name}” can't be added: it isn't kept when the layout renders or exports`);
        return;
      }
      set(name, this.newAttr.value);
      this.newAttr = { name: '', value: '' };
    };
    return (
      <details class="group" open={entries.length > 0}>
        <summary>
          {hidden.length ? 'Other attributes' : 'Attributes'}
          {entries.length ? <span class="count">{entries.length}</span> : null}
        </summary>
        <div class="group-body">
          {entries.map(([name, value]) => (
            <div class="kv" key={`${node.id}:attr:${name}`}>
              <input class="input mono" value={name} aria-label="Attribute" readOnly />
              <input class="input mono" value={value} aria-label={`${name} value`} onChange={(e) => set(name, (e.target as HTMLInputElement).value)} />
              <button class="icon-btn danger" aria-label={`Remove ${name}`} onClick={() => set(name, null)}>
                <Icon name="x" />
              </button>
            </div>
          ))}
          <div class="kv">
            <input class="input mono" placeholder="name" aria-label="New attribute name" value={this.newAttr.name} onInput={(e) => (this.newAttr = { ...this.newAttr, name: (e.target as HTMLInputElement).value })} />
            <input
              class="input mono"
              placeholder="value"
              aria-label="New attribute value"
              value={this.newAttr.value}
              onInput={(e) => (this.newAttr = { ...this.newAttr, value: (e.target as HTMLInputElement).value })}
              onKeyDown={(e) => e.key === 'Enter' && add()}
            />
            <button class="icon-btn" aria-label="Add attribute" onClick={add}>
              <Icon name="plus" />
            </button>
          </div>
        </div>
      </details>
    );
  }

  /** Whether a branch is an `<svg>` or drawn inside one. */
  private inSvg(branch: Branch): boolean {
    const tree = currentTree();
    if (!tree) return false;
    if (canonicalTag(branch.tag) === 'svg') return true;
    const parent = parentOf(branch.id);
    return !!parent && inSvgContext(tree.root, parent.id);
  }

  /** Fill, stroke and the like for SVG branches, per display. Groups pass them on to their shapes. */
  private renderSvgPaint(branch: Branch) {
    if (!this.inSvg(branch)) return null;
    const count = SVG_STYLE_FIELDS.filter(([p]) => branch.styles[state.display as DisplayId]?.[p] !== undefined).length;
    return (
      <details class="group" open={true}>
        <summary>
          SVG paint
          {count ? <span class="count">{count}</span> : null}
        </summary>
        <div class="group-body">
          {SVG_STYLE_FIELDS.map(([prop, label]) => this.styleField(branch, prop, label))}
          <p class="hint">
            {isSvgOnlyTag(branch.tag) || branch.tag === 'svg'
              ? 'Shapes inside inherit these unless they set their own. Set the viewBox and size under Attributes.'
              : 'Shapes inside inherit these unless they set their own.'}
          </p>
        </div>
      </details>
    );
  }

  private renderActions() {
    return (
      <section class="panel-section">
        <div class="row wrap">
          <button class="btn small" onClick={() => wrapSelected()}>
            <Icon name="wrap" /> Wrap
          </button>
          <button class="btn small" onClick={duplicateSelected}>
            <Icon name="copy" /> Duplicate
          </button>
          <button class="btn small danger" onClick={removeSelected}>
            <Icon name="trash" /> Delete
          </button>
        </div>
      </section>
    );
  }

  render() {
    const tree = currentTree();
    if (!tree) return <p class="empty">No tree selected.</p>;
    const node = ((state.selectedId && findNode(tree.root, state.selectedId)) || tree.root) as Branch | Leaf;
    const isRoot = node.id === tree.root.id;
    // Branches drawn inside an SVG (groups, text, gradients) get paint fields instead of box layout.
    const drawn = isBranch(node) && this.inSvg(node) && node.tag !== 'svg';
    return [
      this.renderHead(node, isRoot),
      <div class="panel-body">
        <tw-component-panel />
        <tw-part-panel />
        {isBranch(node)
          ? [
              this.renderBranchBasics(node, isRoot),
              drawn ? null : this.renderTable(node),
              this.renderClasses(node),
              this.renderSvgPaint(node),
              drawn ? null : this.renderLayout(node),
              drawn ? null : this.renderPlacement(node),
              (drawn ? [] : GROUPS).map((g) => {
                const count = g.fields.filter(([p]) => node.styles[state.display as DisplayId]?.[p] !== undefined).length;
                return (
                  <details class="group" open={count > 0}>
                    <summary>
                      {g.title}
                      {count ? <span class="count">{count}</span> : null}
                    </summary>
                    <div class="group-body">{g.fields.map(([prop, label]) => this.styleField(node, prop, label))}</div>
                  </details>
                );
              }),
              this.renderDeclarations(node),
              this.renderMatchedStyles(node),
              this.renderAttributes(node),
              !isRoot && this.renderActions(),
            ]
          : [
              this.renderLeaf(node),
              node.type === 'shape' ? this.renderAttributes(node, [...shapeGeometry(node.value), ...SHAPE_PAINT]) : null,
              this.renderMatchedStyles(node),
              this.renderActions(),
            ]}
        {isRoot && tree.root.children.length === 0 ? <p class="hint" style={{ padding: '0 12px' }}>Select a branch in the canvas or outline to edit it.</p> : null}
        {this.renderDatalists()}
      </div>,
      isRoot ? null : (
        <button class="sr-only" onClick={() => select(null)}>
          Clear selection
        </button>
      ),
    ];
  }
}



/** "Same as LG": short, so it fits beside the display name. */
function keepLabel(display: DisplayId): string {
  const from = getDisplay(display).inherits.slice(-1)[0];
  return from ? `Same as ${getDisplay(from).short}` : 'Same';
}
