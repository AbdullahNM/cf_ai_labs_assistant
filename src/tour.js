const dialog = document.querySelector('#tour-dialog');

if (dialog instanceof HTMLDialogElement) {
  const title = dialog.querySelector('#tour-title');
  const copy = dialog.querySelector('[data-tour-copy]');
  const back = dialog.querySelector('[data-tour-back]');
  const next = dialog.querySelector('[data-tour-next]');
  const end = dialog.querySelector('[data-tour-end]');
  const stepCount = dialog.querySelector('[data-tour-step]');
  const steps = [
    { target: 'guide', heading: 'Start with the guide', text: 'Follow a short introduction before you explore the labs.' },
    { target: 'catalog', heading: 'Browse the catalog', text: 'Open a lab or runbook to see its steps and examples.' },
    { target: 'assistant', heading: 'Ask the assistant', text: 'Ask a question about a lab, then follow the linked sources.' },
  ];
  let index = 0;
  let opener = null;
  let target = null;
  let active = false;
  let restoreOnClose = true;
  const chat = document.querySelector('#chat-dialog');

  function clearTarget() {
    target?.classList.remove('tour-target');
    target = null;
  }

  function positionCallout() {
    if (!active || !target || !dialog.open) return;
    const rect = target.getBoundingClientRect();
    const box = dialog.getBoundingClientRect();
    const pad = 12;
    const left = Math.max(pad, Math.min(innerWidth - box.width - pad, rect.left + rect.width / 2 - box.width / 2));
    const below = rect.bottom + pad;
    const top = below + box.height <= innerHeight - pad
      ? below
      : Math.max(pad, rect.top - box.height - pad);
    dialog.style.setProperty('--tour-left', `${left}px`);
    dialog.style.setProperty('--tour-top', `${top}px`);
  }

  function showStep() {
    clearTarget();
    const step = steps[index];
    target = document.querySelector(`[data-tour="${step.target}"]`);
    if (!target) {
      finish(false);
      return;
    }
    target.classList.add('tour-target');
    if (title) title.textContent = step.heading;
    if (copy) copy.textContent = step.text;
    if (stepCount) stepCount.textContent = `Step ${index + 1} of ${steps.length}`;
    if (back instanceof HTMLButtonElement) back.disabled = index === 0;
    if (next instanceof HTMLButtonElement) next.textContent = index === steps.length - 1 ? 'Open assistant' : 'Next';
    target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    requestAnimationFrame(positionCallout);
    if (title instanceof HTMLElement) title.focus({ preventScroll: true });
  }

  function start(trigger) {
    if (!steps.every(step => document.querySelector(`[data-tour="${step.target}"]`))) return;
    if (dialog.open) {
      clearTarget();
    } else {
      opener = trigger instanceof HTMLElement ? trigger : null;
      restoreOnClose = true;
      dialog.show();
    }
    index = 0;
    active = true;
    showStep();
  }

  function finish(openAssistant) {
    if (!dialog.open) return;
    active = false;
    clearTarget();
    restoreOnClose = !openAssistant;
    dialog.close();
    if (openAssistant) {
      const launcher = document.querySelector('#chat-launcher[data-chat-open]');
      if (launcher instanceof HTMLElement) launcher.click();
    }
  }

  dialog.addEventListener('close', () => {
    active = false;
    clearTarget();
    const restore = opener;
    opener = null;
    if (restoreOnClose && restore?.isConnected) restore.focus();
    restoreOnClose = true;
  });

  dialog.addEventListener('cancel', () => {
    active = false;
    clearTarget();
  });

  back?.addEventListener('click', () => {
    if (index > 0) {
      index -= 1;
      showStep();
    }
  });

  next?.addEventListener('click', () => {
    if (index < steps.length - 1) {
      index += 1;
      showStep();
    } else {
      finish(true);
    }
  });

  end?.addEventListener('click', () => finish(false));

  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
    const trigger = event.target.closest('[data-tour-start]');
    if (trigger) {
      event.preventDefault();
      start(trigger);
    }
  });

  addEventListener('scroll', positionCallout, { passive: true });
  addEventListener('resize', positionCallout);
  document.addEventListener('keydown', event => {
    if (!active || chat?.open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      finish(false);
    }
  });

  const tourQuery = new URLSearchParams(location.search).get('tour') === '1';
  if (['/', '/labs'].includes(location.pathname) && tourQuery) {
    start(document.querySelector('[data-tour-start]'));
  }
}
