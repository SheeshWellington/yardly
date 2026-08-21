import { Injectable, signal, computed } from '@angular/core';

const STORAGE_KEY = 'yardly_disabled_sources';

@Injectable({ providedIn: 'root' })
export class SourcePreferencesService {
  private readonly _disabled = signal<Set<string>>(this.load());

  readonly disabledSources = computed(() => Array.from(this._disabled()));

  isEnabled(source: string): boolean {
    return !this._disabled().has(source);
  }

  toggle(source: string): void {
    this._disabled.update(set => {
      const next = new Set(set);
      if (next.has(source)) next.delete(source);
      else next.add(source);
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(next))); } catch {}
      return next;
    });
  }

  private load(): Set<string> {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return new Set(JSON.parse(raw) as string[]);
    } catch {}
    return new Set();
  }
}
