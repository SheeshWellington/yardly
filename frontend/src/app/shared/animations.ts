import { trigger, style, transition, animate } from '@angular/animations';

export const modalAnimation = trigger('modal', [
  transition(':enter', [
    style({ opacity: 0, transform: 'scale(0.95) translateY(8px)' }),
    animate('220ms cubic-bezier(0.22,1,0.36,1)',
      style({ opacity: 1, transform: 'scale(1) translateY(0)' })),
  ]),
  transition(':leave', [
    animate('150ms ease-in',
      style({ opacity: 0, transform: 'scale(0.96) translateY(6px)' })),
  ]),
]);

export const backdropAnimation = trigger('backdrop', [
  transition(':enter', [
    style({ opacity: 0 }),
    animate('200ms ease', style({ opacity: 1 })),
  ]),
  transition(':leave', [
    animate('150ms ease', style({ opacity: 0 })),
  ]),
]);

export const dropdownAnimation = trigger('dropdown', [
  transition(':enter', [
    style({ opacity: 0, transform: 'translateY(-6px) scale(0.97)' }),
    animate('150ms cubic-bezier(0.22,1,0.36,1)',
      style({ opacity: 1, transform: 'translateY(0) scale(1)' })),
  ]),
  transition(':leave', [
    animate('100ms ease-in',
      style({ opacity: 0, transform: 'translateY(-4px) scale(0.97)' })),
  ]),
]);

export const drawerAnimation = trigger('drawer', [
  transition(':enter', [
    style({ transform: 'translateX(100%)' }),
    animate('300ms cubic-bezier(0.22,1,0.36,1)', style({ transform: 'translateX(0)' })),
  ]),
  transition(':leave', [
    animate('220ms ease-in', style({ transform: 'translateX(100%)' })),
  ]),
]);

export const sheetAnimation = trigger('sheet', [
  transition(':enter', [
    style({ transform: 'translateY(100%)' }),
    animate('300ms cubic-bezier(0.22,1,0.36,1)', style({ transform: 'translateY(0)' })),
  ]),
  transition(':leave', [
    animate('220ms ease-in', style({ transform: 'translateY(100%)' })),
  ]),
]);

export const calMonthAnimation = trigger('calMonth', [
  transition('* => next, * => next2', [
    style({ opacity: 0, transform: 'translateX(30px)' }),
    animate('220ms cubic-bezier(0.22,1,0.36,1)', style({ opacity: 1, transform: 'translateX(0)' })),
  ]),
  transition('* => prev, * => prev2', [
    style({ opacity: 0, transform: 'translateX(-30px)' }),
    animate('220ms cubic-bezier(0.22,1,0.36,1)', style({ opacity: 1, transform: 'translateX(0)' })),
  ]),
]);
