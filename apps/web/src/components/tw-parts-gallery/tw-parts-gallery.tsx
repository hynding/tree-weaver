import { Component, h } from '@stencil/core';
import { findPageLayout, findPart, PAGE_LAYOUTS, PART_SLOTS, partsForSlot, type PageLayout, type Part, type PartSlot } from '@tree-weaver/branches';
import { createTree, findNode, isComponentTreeId, renderDocument, type Tree } from '@tree-weaver/core';
import { addTree, allKits, changePageLayoutAt, currentTree, insertBlueprint, swapPartAt } from '../../store/actions';
import { state } from '../../store/editor';
import { trapFocus } from '../../utils/modal';
import { Icon } from '../../utils/icons';

/** Size each preview is rendered at, scaled down to fit its card. */
const PREVIEW: Record<'layouts' | PartSlot, { w: number; h: number }> = {
  layouts: { w: 1280, h: 960 },
  header: { w: 1100, h: 240 },
  hero: { w: 1280, h: 800 },
  content: { w: 960, h: 1000 },
  sidebar: { w: 420, h: 640 },
  section: { w: 1280, h: 760 },
  footer: { w: 1100, h: 400 },
};

/**
 * The layouts and parts gallery: page layouts modelled on popular themes and sites, and the
 * parts they are made of, each with a live preview. Plant a layout as a new tree or move the
 * current page into it; insert a part, or swap the selected part for another of its slot.
 */
@Component({ tag: 'tw-parts-gallery' })
export class TwPartsGallery {
  private dialogEl?: HTMLElement;
  private releaseFocus?: () => void;
  /** Previews by tab and id, rendered once per dialog with the forest's kits. */
  private previews = new Map<string, string>();

  private resize = new ResizeObserver((entries) => {
    for (const e of entries) {
      const w = Number((e.target as HTMLElement).dataset.renderWidth) || 1280;
      (e.target as HTMLElement).style.setProperty('--thumb-scale', String(e.contentRect.width / w));
    }
  });

  disconnectedCallback() {
    this.releaseFocus?.();
    this.resize.disconnect();
  }

  componentDidLoad() {
    if (this.dialogEl) this.releaseFocus = trapFocus(this.dialogEl, this.close);
    this.dialogEl?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }

  private close = () => {
    state.dialog = null;
    state.partsTarget = null;
  };

  private preview(key: string, make: () => Tree): string {
    let html = this.previews.get(key);
    if (!html) {
      html = renderDocument(make(), { kits: allKits() });
      this.previews.set(key, html);
    }
    return html;
  }

  /** The part the gallery swaps, while it is still in the current tree. */
  private target(): { id: string; part: Part } | null {
    const tree = currentTree();
    const id = state.partsTarget;
    if (!tree || !id || !findNode(tree.root, id)) return null;
    const hit = findPart(tree.root, id);
    return hit && hit.branch.id === id ? { id, part: hit.part } : null;
  }

  private thumb(tab: 'layouts' | PartSlot, key: string, label: string, make: () => Tree) {
    const size = PREVIEW[tab];
    return (
      <div class="gallery-thumb" aria-hidden="true" data-render-width={String(size.w)} style={{ aspectRatio: `${size.w} / ${size.h}` }} ref={(el) => el && this.resize.observe(el)}>
        <iframe sandbox="" tabIndex={-1} title={`${label} preview`} srcdoc={this.preview(key, make)} style={{ width: `${size.w}px`, height: `${size.h}px` }} />
      </div>
    );
  }

  private renderLayout(l: PageLayout) {
    const tree = currentTree();
    const page = tree && !isComponentTreeId(tree.id) ? findPageLayout(tree.root) : null;
    return (
      <li class="gallery-card">
        {this.thumb('layouts', `layout:${l.id}`, l.label, () => l.create(l.label))}
        <div class="gallery-info">
          <h3>{l.label}</h3>
          <p class="hint">{l.description}</p>
          <p class="gallery-meta">
            <span>Inspired by: {l.inspiration}</span>
          </p>
        </div>
        <div class="row">
          <button class="btn primary grow" onClick={() => (this.close(), addTree(l.id))}>
            <Icon name="plus" /> New tree
          </button>
          {page ? (
            page.layout.id === l.id ? (
              <span class="badge">This page</span>
            ) : (
              <button class="btn grow" title={`Move this page's parts into the ${l.label} layout`} onClick={() => (this.close(), changePageLayoutAt(page.branch.id, l.id))}>
                <Icon name="swap" /> Use for this page
              </button>
            )
          ) : null}
        </div>
      </li>
    );
  }

  /** Insert a part: on a page layout, beside the selected part (or into the grid), else into the selection. */
  private insert(p: Part) {
    const tree = currentTree();
    const page = tree && state.selectedId ? findPageLayout(tree.root, state.selectedId) : tree ? findPageLayout(tree.root) : null;
    if (!tree || !page) return insertBlueprint(p.id);
    const around = state.selectedId ? findPart(tree.root, state.selectedId) : null;
    const child = around && page.branch.children.find((c) => c.id === around.branch.id || (c.kind === 'branch' && c.children.some((g) => g.id === around.branch.id)));
    if (child) insertBlueprint(p.id, child.id, 'after');
    else insertBlueprint(p.id, page.branch.id, 'inside');
  }

  private renderPart(p: Part, target: { id: string; part: Part } | null) {
    const pad = p.slot === 'content' || p.slot === 'sidebar';
    const make = () => {
      const tree = createTree(p.label);
      tree.root.styles = { lg: { margin: '0', ...(pad ? { padding: '0 16px' } : {}) } };
      tree.root.children = [p.create()];
      return tree;
    };
    const current = target?.part.id === p.id;
    return (
      <li class={{ 'gallery-card': true, current }}>
        {this.thumb(p.slot, `part:${p.id}`, p.label, make)}
        <div class="gallery-info">
          <h3>{p.label}</h3>
          <p class="hint">{p.description}</p>
          <p class="gallery-meta">
            <span>Inspired by: {p.inspiration}</span>
          </p>
        </div>
        {target && target.part.slot === p.slot ? (
          current ? (
            <span class="badge">Selected</span>
          ) : (
            <button class="btn primary" onClick={() => (this.close(), swapPartAt(target.id, p.id))}>
              <Icon name="swap" /> Swap in
            </button>
          )
        ) : (
          <button class="btn primary" onClick={() => (this.close(), this.insert(p))}>
            <Icon name="plus" /> Insert
          </button>
        )}
      </li>
    );
  }

  render() {
    const tab = state.partsTab;
    const target = this.target();
    const tabs = [{ id: 'layouts', label: 'Page layouts' }, ...PART_SLOTS.map((s) => ({ id: s.id, label: s.plural }))];
    const slot = PART_SLOTS.find((s) => s.id === tab);
    return (
      <div class="dialog-backdrop" onClick={(e) => e.target === e.currentTarget && this.close()}>
        <div class="dialog wide" role="dialog" aria-modal="true" aria-labelledby="parts-title" ref={(el) => (this.dialogEl = el)}>
          <header>
            <h2 id="parts-title">Layouts and parts</h2>
            <button class="icon-btn" aria-label="Close" onClick={this.close}>
              <Icon name="x" />
            </button>
          </header>
          <div class="tabs parts-tabs" role="tablist" aria-label="Layouts and parts">
            {tabs.map((t) => (
              <button role="tab" aria-selected={String(tab === t.id)} aria-controls="parts-panel" onClick={() => (state.partsTab = t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          <div class="dialog-body" id="parts-panel" role="tabpanel">
            <p class="hint" style={{ margin: '0' }}>
              {slot
                ? target && target.part.slot === slot.id
                  ? `Pick a ${slot.label.toLowerCase()} to replace “${target.part.label}”. It keeps its place in the page grid; undo swaps it back.`
                  : `${slot.description}. Insert one into the selection, or select a ${slot.label.toLowerCase()} on the page to swap it.`
                : 'Page layouts modelled on popular WordPress themes and sites: a grid of named areas, each holding a part you can swap. Start a new tree from one, or move this page’s parts into it.'}
            </p>
            <ul class="gallery" key={tab}>
              {slot ? partsForSlot(slot.id).map((p) => this.renderPart(p, target)) : PAGE_LAYOUTS.map((l) => this.renderLayout(l))}
            </ul>
          </div>
        </div>
      </div>
    );
  }
}
