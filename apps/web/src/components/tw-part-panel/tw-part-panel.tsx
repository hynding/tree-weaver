import { Component, h } from '@stencil/core';
import { findPageLayout, findPart, getPartSlot, PAGE_LAYOUTS, partsForSlot } from '@tree-weaver/branches';
import { isComponentTreeId } from '@tree-weaver/core';
import { changePageLayoutAt, currentTree, openPartsGallery, select, swapPartAt } from '../../store/actions';
import { state } from '../../store/editor';
import { Icon } from '../../utils/icons';

/**
 * Page layouts and parts in the inspector: the part the selection belongs to, with buttons to
 * step through the other parts of its slot or browse them, and the page's layout, to move its
 * parts into another one.
 */
@Component({ tag: 'tw-part-panel' })
export class TwPartPanel {
  render() {
    const tree = currentTree();
    if (!tree || isComponentTreeId(tree.id) || tree.root.tag === 'svg') return null;
    const id = state.selectedId ?? tree.root.id;
    const hit = findPart(tree.root, id);
    const page = findPageLayout(tree.root, id);
    if (!hit && !page) return null;
    let partRow = null;
    if (hit) {
      const slot = getPartSlot(hit.part.slot)!;
      const choices = partsForSlot(hit.part.slot);
      const index = choices.findIndex((p) => p.id === hit.part.id);
      const step = (delta: number) => swapPartAt(hit.branch.id, choices[(index + delta + choices.length) % choices.length].id);
      partRow = [
        <p class="part-name">
          {slot.label}: {hit.part.label}
          <span class="hint" style={{ fontWeight: '400' }}>
            {index + 1} of {choices.length}
          </span>
        </p>,
        <div class="row">
          <button class="icon-btn" title={`Previous ${slot.label.toLowerCase()}`} aria-label={`Previous ${slot.label.toLowerCase()}`} onClick={() => step(-1)}>
            <Icon name="left" />
          </button>
          <button class="icon-btn" title={`Next ${slot.label.toLowerCase()}`} aria-label={`Next ${slot.label.toLowerCase()}`} onClick={() => step(1)}>
            <Icon name="right" />
          </button>
          <button class="btn small grow" onClick={() => openPartsGallery(hit.part.slot, hit.branch.id)}>
            <Icon name="swap" /> Swap {slot.label.toLowerCase()}…
          </button>
          {hit.branch.id !== id ? (
            <button class="btn small" title="Select the whole part" onClick={() => select(hit.branch.id)}>
              <Icon name="parent" /> Select
            </button>
          ) : null}
        </div>,
      ];
    }
    return (
      <section class="panel-section part-panel">
        <h3 class="panel-title">{hit ? 'Part' : 'Page layout'}</h3>
        {partRow}
        {page ? (
          <div class="row">
            <label class="hint" htmlFor="page-layout">
              Layout
            </label>
            <select id="page-layout" class="select grow" onChange={(e) => changePageLayoutAt(page.branch.id, (e.target as HTMLSelectElement).value)}>
              {PAGE_LAYOUTS.map((l) => (
                <option value={l.id} selected={l.id === page.layout.id} title={l.description}>
                  {l.label}
                </option>
              ))}
            </select>
            <button class="icon-btn" title="Browse page layouts" aria-label="Browse page layouts" onClick={() => openPartsGallery('layouts')}>
              <Icon name="layout" />
            </button>
          </div>
        ) : null}
      </section>
    );
  }
}
