export const BROWSER_CSS = `
.mtg-browser__head {
  display: flex; align-items: baseline; gap: var(--mtg-space-2);
  width: 100%; padding: 0; margin: 0;
  background: none; border: 0; border-radius: var(--mtg-radius-sm);
  font: inherit; color: inherit; text-align: left;
}
button.mtg-browser__head { cursor: pointer; }
button.mtg-browser__head:hover .mtg-zone__label { color: var(--mtg-ink); }
.mtg-browser__head > .mtg-zone__count[data-zero='true'] { display: none; }
.mtg-browser__newest {
  margin-left: auto; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: var(--mtg-text-xs); color: var(--mtg-ink-faint);
}
.mtg-browser__list {
  display: flex; flex-direction: column; gap: 2px;
  flex: 1 1 auto; min-height: 0; max-height: 16rem; overflow-y: auto;
  margin: 0; padding: 0; list-style: none;
}
.mtg-browser__row { display: flex; min-width: 0; }
.mtg-browser__card {
  display: flex; align-items: baseline; gap: var(--mtg-space-2);
  width: 100%; padding: 1px var(--mtg-space-1); margin: 0;
  background: none; border: 0; border-radius: var(--mtg-radius-sm);
  font: inherit; font-size: var(--mtg-text-sm); color: inherit; text-align: left;
  cursor: pointer;
}
.mtg-browser__card:hover, .mtg-browser__card:focus-visible { background: var(--mtg-surface-raised); }
.mtg-browser__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mtg-browser[data-has-actions='true'] > .mtg-browser__head {
  padding: 2px var(--mtg-space-1);
  border: 1px solid var(--mtg-accent);
  background: var(--mtg-accent-soft);
  color: var(--mtg-accent);
  font-weight: 700;
}
.mtg-browser[data-has-actions='true'] > .mtg-browser__head .mtg-zone__label,
.mtg-browser[data-has-actions='true'] > .mtg-browser__head .mtg-zone__count {
  color: var(--mtg-accent);
}
.mtg-browser__action-dot {
  margin-inline-start: auto; flex: none;
  font-size: 0.625rem; color: var(--mtg-accent);
}
.mtg-zone-dialog {
  --zone-safe-left: max(var(--shell-camera-inset, 0px), env(safe-area-inset-left));
  --zone-safe-right: max(var(--shell-camera-inset, 0px), env(safe-area-inset-right));
  inset-inline: var(--zone-safe-left) var(--zone-safe-right);
  width: min(54rem, calc(100vw - 2rem - var(--zone-safe-left) - var(--zone-safe-right)));
  height: min(44rem, calc(100dvh - 2rem));
  max-width: none; max-height: none; box-sizing: border-box;
  padding: var(--mtg-space-3); color: var(--mtg-ink);
  background: var(--mtg-surface-rail); border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-lg);
}
.mtg-zone-dialog[open] { display: flex; flex-direction: column; gap: var(--mtg-space-3); }
.mtg-zone-dialog::backdrop { background: color-mix(in oklab, var(--mtg-card-edge) 65%, transparent); }
.mtg-zone-dialog__head {
  display: flex; align-items: center; justify-content: space-between; gap: var(--mtg-space-2);
  flex: none; font-size: var(--mtg-text-sm);
}
.mtg-zone-dialog__head-actions {
  display: flex; align-items: center; gap: var(--mtg-space-2);
}
.mtg-zone-dialog__head .mtg-btn { min-width: 44px; min-height: 44px; }
.mtg-zone-dialog__body {
  position: relative;
  flex: 1; min-height: 0; display: grid;
  grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr); gap: var(--mtg-space-3);
}
.mtg-zone-dialog__body[data-inspect='true'] {
  grid-template-columns: minmax(0, 1fr);
}
.mtg-zone-dialog__body[data-inspect='true'] > .mtg-browser__list {
  display: none;
}
.mtg-zone-dialog .mtg-browser__list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(clamp(7rem, 15vw, 9.5rem), 1fr));
  align-content: start;
  gap: var(--mtg-space-2);
  max-height: none; overscroll-behavior: contain;
  padding: 2px;
}
.mtg-zone-dialog .mtg-browser__card {
  flex-direction: column; align-items: stretch; gap: var(--mtg-space-1);
  min-height: 44px; padding: var(--mtg-space-1);
  border: 1px solid var(--mtg-line);
  border-radius: var(--mtg-radius-md);
  background: var(--mtg-surface-inset);
}
.mtg-zone-dialog .mtg-browser__face {
  display: block; width: 100%;
}
.mtg-zone-dialog .mtg-browser__face > .mtg-card {
  --card-w: 100%; width: 100%;
  --rules-type: var(--mtg-text-sm);
}
.mtg-zone-dialog .mtg-browser__caption {
  display: flex; align-items: center; gap: var(--mtg-space-1);
  min-width: 0;
}
.mtg-zone-dialog .mtg-browser__card[data-playable='true'] {
  border: 2px solid var(--mtg-accent);
  box-shadow: 0 0 10px 1px var(--mtg-accent-soft);
  font-weight: 600;
}
.mtg-zone-dialog .mtg-browser__card[aria-pressed='true'] { background: var(--mtg-accent-soft); color: var(--mtg-accent); }
.mtg-zone-dialog .mtg-browser__name {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: var(--mtg-text-xs);
}
.mtg-zone-dialog__preview {
  position: relative; flex: 1; min-width: 0; min-height: 0;
  container-type: size; display: grid; place-items: center;
}
.mtg-zone-dialog__preview > .mtg-card { --card-w: min(100cqw, calc(100cqh * 63 / 88)); }
.mtg-zone-dialog__preview:has(> .mtg-faceflip) {
  grid-template-rows: auto auto; align-content: center; gap: var(--mtg-space-1);
}
.mtg-zone-dialog__preview:has(> .mtg-faceflip) > .mtg-card {
  --card-w: min(100cqw, calc((100cqh - 52px) * 63 / 88));
}
.mtg-zone-dialog__preview > .mtg-faceflip { min-block-size: 40px; max-inline-size: 100%; }
.mtg-zone-dialog__preview[data-playable='true'] > .mtg-card {
  outline: 2px solid var(--mtg-accent);
  outline-offset: 2px;
}
.mtg-zone-dialog__card-modal {
  position: absolute; z-index: 4;
  inset: 0; margin: auto; align-self: center; justify-self: center;
  display: flex; flex-direction: column; gap: var(--mtg-space-2);
  width: min(16rem, calc(100% - 1rem)); height: fit-content; max-height: calc(100% - 1rem); overflow-y: auto;
  padding: var(--mtg-space-2);
  background: color-mix(in oklab, var(--mtg-surface-rail) 96%, transparent);
  border: 1px solid var(--mtg-accent);
  border-radius: var(--mtg-radius-md);
  box-shadow: var(--mtg-shadow-table);
}
.mtg-zone-dialog__modal-footer {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--mtg-space-1);
}
.mtg-zone-dialog__card-modal .mtg-btn { min-block-size: 40px; white-space: normal; text-align: center; }
@media (pointer: coarse) {
  .mtg-zone-dialog__card-modal .mtg-btn { min-block-size: 44px; }
}
@media (max-width: 44rem) {
  .mtg-zone-dialog__body:not([data-inspect='true']) {
    grid-template-columns: minmax(0, 1fr);
  }
  .mtg-zone-dialog__body:not([data-inspect='true']) > .mtg-zone-dialog__preview {
    display: none;
  }
}
`;
