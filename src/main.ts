import { initializeSqlite } from './app/data/database';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';
import { WebRuntime, webRuntime } from './app/data/web-runtime';
import { SESSION_STORAGE } from './app/services/session.service';
import { WebStartupComponent } from './app/components/web-startup/web-startup.component';

function startDesktop() {
  return initializeSqlite().then(() => bootstrapApplication(AppComponent, appConfig))
  .catch((err) => {
    console.error(err);
    document.body.textContent = `Could not open local database: ${err.message}. Your existing data has been retained.`;
    const api=window.electronAPI?.database?.state;
    if(!api)return;
    const restore=document.createElement('input');restore.type='file';restore.accept='.json,application/json';
    const label=document.createElement('p');label.textContent='Restore a full backup to recover:';
    document.body.append(label,restore);
    restore.addEventListener('change',async()=>{
      const file=restore.files?.[0];if(!file)return;
      try {
        const snapshot=await api.snapshot();
        await api.restore({text:await file.text(),revision:snapshot.revision});
        location.reload();
      } catch(error) { label.textContent=`Could not restore backup: ${(error as Error).message}`; }
    });
  });
}

async function startWeb() {
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  const applySystemTheme = ({ matches }: MediaQueryList | MediaQueryListEvent) => {
    document.documentElement.classList.toggle('dark-theme', matches);
  };
  applySystemTheme(systemTheme);
  const host = document.createElement('app-web-startup');
  document.body.append(host);
  const startup = await bootstrapApplication(WebStartupComponent);
  systemTheme.addEventListener('change', applySystemTheme);
  startup.onDestroy(() => systemTheme.removeEventListener('change', applySystemTheme));
  applySystemTheme(systemTheme);
  const screen = startup.components[0].instance as WebStartupComponent;
  if (!window.isSecureContext) return;

  try {
    const runtime = new WebRuntime();
    await initializeSqlite(await runtime.connect());
    webRuntime.set(runtime);
    const storage = new Map<string, string>();
    const tabStorage: Storage = {
      get length() { return storage.size; },
      clear: () => storage.clear(),
      getItem: key => storage.get(key) ?? null,
      key: index => [...storage.keys()][index] ?? null,
      removeItem: key => { storage.delete(key); },
      setItem: (key, value) => { storage.set(key, value); },
    };
    await bootstrapApplication(AppComponent, {
      providers: [...appConfig.providers, { provide: SESSION_STORAGE, useValue: tabStorage }],
    });
    startup.destroy();
    host.remove();
    runtime.start();
  } catch (error) {
    screen.showFailure(error);
  }
}

if (window.electronAPI) void startDesktop();
else void startWeb();

window.addEventListener('unhandledrejection', event => {
  alert(`The operation could not be saved: ${event.reason?.message ?? event.reason}`);
});
