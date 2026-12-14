export async function setupPWA() {
  const status = document.querySelector('#offline-status'), update = document.querySelector('#update-app'), install = document.querySelector('#install-app');
  let registration, prompt;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; install.hidden = false; });
  install.onclick = async () => { await prompt?.prompt(); prompt = null; install.hidden = true; };
  if (!('serviceWorker' in navigator)) { status.textContent = 'Offline caching unavailable'; return; }
  const report = async () => {
    if (!navigator.serviceWorker.controller) { status.textContent = 'Finishing offline setup…'; return; }
    try {
      const channel = new MessageChannel();
      channel.port1.onmessage = ({ data }) => { status.textContent = data.ready ? `Ready offline${navigator.onLine ? '' : ' · offline now'}` : 'Offline setup incomplete · reconnect'; };
      navigator.serviceWorker.controller.postMessage({ type: 'CACHE_STATUS' }, [channel.port2]);
    } catch { status.textContent = 'Offline readiness unknown'; }
  };
  try {
    registration = await navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), { scope: new URL('../', import.meta.url).href });
    const waiting = () => { update.hidden = !registration.waiting || !navigator.serviceWorker.controller; };
    waiting(); registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', waiting));
    let updating = false;
    update.onclick = () => {
      if (!confirm('Update and reload the app? Export unsaved edits first. If you are cooking, you can leave this update until later.')) return;
      updating = true; registration.waiting?.postMessage({ type: 'ACTIVATE_UPDATE' });
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); else { waiting(); report(); } });
    window.addEventListener('online', report); window.addEventListener('offline', report);
    await navigator.serviceWorker.ready; waiting(); await report();
  } catch { status.textContent = 'Offline setup failed · reconnect to retry'; }
}
