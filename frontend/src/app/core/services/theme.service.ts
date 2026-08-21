import { Injectable, signal } from '@angular/core';

// All tokens that differ in dark mode. Applied as inline styles on <html>
// so they cannot be overridden by any CSS rule (inline > specificity).
const DARK_TOKENS: Record<string, string> = {
  '--color-primary':        '#66BB6A',
  '--color-primary-light':  '#81C784',
  '--color-primary-dark':   '#4CAF50',
  '--color-accent':         '#FFB300',
  '--color-accent-light':   '#FFCA28',
  '--color-surface':        '#1E1E1E',
  '--color-bg':             '#121212',
  '--color-on-surface':     '#E0E0E0',
  '--color-muted':          '#9E9E9E',
  '--color-border':         '#2C2C2C',
  '--color-error':          '#EF5350',
  '--color-primary-subtle': 'rgba(102, 187, 106, 0.15)',
  '--color-hover-tint':     'rgba(102, 187, 106, 0.08)',
  '--color-warning-bg':     'rgba(255, 193, 7, 0.08)',
  '--color-warning-border': 'rgba(255, 193, 7, 0.25)',
  '--color-warning-text':   '#FFB300',
  '--type-garage':          '#64B5F6',
  '--type-estate':          '#CE93D8',
  '--type-moving':          '#FF8A65',
  '--type-multi':           '#4DB6AC',
  '--type-other':           '#9E9E9E',
  '--shadow-sm':            '0 1px 3px rgba(0,0,0,.5), 0 1px 2px rgba(0,0,0,.4)',
  '--shadow-md':            '0 4px 6px rgba(0,0,0,.5), 0 2px 4px rgba(0,0,0,.4)',
  '--shadow-lg':            '0 10px 20px rgba(0,0,0,.6), 0 4px 8px rgba(0,0,0,.4)',
};

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly _dark = signal(false);
  readonly isDark = this._dark.asReadonly();

  constructor() {
    const stored = localStorage.getItem('theme');
    const prefersDark = stored
      ? stored === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;
    this.apply(prefersDark);
  }

  toggle(): void {
    this.apply(!this._dark());
  }

  private apply(dark: boolean): void {
    this._dark.set(dark);
    const root = document.documentElement;

    if (dark) {
      for (const [prop, val] of Object.entries(DARK_TOKENS)) {
        root.style.setProperty(prop, val);
      }
      root.style.colorScheme = 'dark';
    } else {
      for (const prop of Object.keys(DARK_TOKENS)) {
        root.style.removeProperty(prop);
      }
      root.style.colorScheme = '';
    }

    // body.dark-theme drives .brand-logo filter and Material datepicker overrides in styles.scss
    document.body.classList.toggle('dark-theme', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }
}
