// Temporary session diagnostic. No module load or DOM work without explicit opt-in.
if (new URLSearchParams(location.search).get('phoneCapture') === '1') {
  const enable = document.createElement('button');
  enable.type = 'button';
  enable.textContent = 'Enable viewport capture';
  enable.style.cssText =
    'position:fixed;top:max(8px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:1000;min-height:44px;padding:0 12px;background:#153d3d;color:white;border:1px solid #7bbdbc;border-radius:6px;font:600 14px system-ui';
  enable.onpointerdown = (event) => event.preventDefault();
  enable.onclick = async () => {
    if (!document.querySelector('.mtg-board')) return;
    enable.disabled = true;
    try {
      const { installPhoneCapture } = await import('./phone-capture.mjs');
      enable.remove();
      installPhoneCapture({ enabled: true });
    } catch (error) {
      enable.disabled = false;
      enable.textContent = 'Capture unavailable · retry';
      console.error('Viewport capture could not load', error);
    }
  };
  document.body.append(enable);
}
