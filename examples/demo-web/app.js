import { invoke, isTauri } from '@tauri-apps/api/core';

const byId = (id) => document.querySelector(`[data-testid="${id}"]`);

const badge = byId('tauri-badge');
const nameInput = byId('name-input');
const greeting = byId('greeting');
const version = byId('version');
const error = byId('error');

badge.textContent = isTauri() ? 'running inside a mocked Tauri' : 'plain browser';

function showError(cause) {
  error.textContent = cause instanceof Error ? cause.message : String(cause);
}

byId('greet').addEventListener('click', async () => {
  greeting.textContent = '';
  error.textContent = '';
  try {
    const response = await invoke('greet', { name: nameInput.value });
    greeting.textContent = response.message;
  } catch (cause) {
    showError(cause);
  }
});

byId('get-version').addEventListener('click', async () => {
  version.textContent = '';
  error.textContent = '';
  try {
    version.textContent = await invoke('app_version');
  } catch (cause) {
    showError(cause);
  }
});

byId('explode').addEventListener('click', async () => {
  error.textContent = '';
  try {
    await invoke('explode');
  } catch (cause) {
    showError(cause);
  }
});

byId('toggle-theme').addEventListener('click', () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
});
