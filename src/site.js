const root = document.documentElement;
const preferenceKey = 'labs-theme';
const choices = ['system', 'light', 'dark'];

function applyTheme(choice) {
  if (choice === 'system') delete root.dataset.theme;
  else root.dataset.theme = choice;
}

try {
  const saved = localStorage.getItem(preferenceKey);
  if (choices.includes(saved)) applyTheme(saved);
} catch {
  // The system theme still works when browser storage is unavailable.
}

function revealDetails() {
  const id = location.hash.slice(1);
  const details = document.getElementById(id)?.closest('details');
  if (details) details.open = true;
}

addEventListener('DOMContentLoaded', () => {
  const appearance = document.querySelector('#appearance');
  appearance.value = root.dataset.theme ?? 'system';
  appearance.labels[0].hidden = false;
  appearance.addEventListener('change', () => {
    const choice = appearance.value;
    applyTheme(choice);
    try { localStorage.setItem(preferenceKey, choice); } catch {
      // The selected theme applies on this page even without browser storage.
    }
  });

  revealDetails();
  addEventListener('hashchange', revealDetails);
});
