export const PRINTED_GALLERY_READY = `(() => {
  const status = [...document.querySelectorAll('[role="status"]')]
    .map((node) => node.textContent ?? '')
    .find((text) => /^\\d+ of \\d+ shown$/.test(text));
  return status && document.querySelector('[aria-label="Search cards"]') ? status : null;
})()`;

export const PAGED_GALLERY_READY = `(() => {
  const status = ${PRINTED_GALLERY_READY};
  if (!status) return null;
  const matching = Number(status.split(' ')[0]);
  const drawn = document.querySelectorAll('[data-physical-id]').length;
  return drawn > 0 && drawn < matching ? status : null;
})()`;
