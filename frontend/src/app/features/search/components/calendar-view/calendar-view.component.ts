import { Component, Input, OnInit, inject, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { SearchStore } from '../../state/search.store';
import { WeatherService } from '../../../../core/services/weather.service';
import { calMonthAnimation } from '../../../../shared/animations';

interface CalendarDay {
  date: string;        // YYYY-MM-DD
  dayNum: number;
  inMonth: boolean;
  isToday: boolean;
  saleCount: number;
}

@Component({
  selector: 'app-calendar-view',
  standalone: true,
  imports: [CommonModule, MatIconModule],
  templateUrl: './calendar-view.component.html',
  styleUrls: ['./calendar-view.component.scss'],
  animations: [calMonthAnimation],
})
export class CalendarViewComponent implements OnInit {
  @Input() store!: SearchStore;

  weather = inject(WeatherService);

  currentYear = signal(new Date().getFullYear());
  currentMonth = signal(new Date().getMonth()); // 0-indexed
  calState = signal<string>('idle');

  private today = new Date().toISOString().substring(0, 10);

  readonly WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

  readonly monthLabel = computed(() => {
    return new Date(this.currentYear(), this.currentMonth(), 1)
      .toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  });

  readonly calendarDays = computed((): CalendarDay[] => {
    const year = this.currentYear();
    const month = this.currentMonth();
    const firstDay = new Date(year, month, 1).getDay(); // 0=Sun
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrev  = new Date(year, month, 0).getDate();

    const salesByDate = new Map<string, number>();
    for (const sale of this.store.sales()) {
      const start = sale.startDate;
      const end   = sale.endDate ?? sale.startDate;
      // mark every day in range
      let d = new Date(start + 'T12:00:00');
      const endDate = new Date(end + 'T12:00:00');
      while (d <= endDate) {
        const key = d.toISOString().substring(0, 10);
        salesByDate.set(key, (salesByDate.get(key) ?? 0) + 1);
        d = new Date(d.getTime() + 86400000);
      }
    }

    const days: CalendarDay[] = [];

    // Leading days from previous month
    for (let i = 0; i < firstDay; i++) {
      const d = daysInPrev - firstDay + 1 + i;
      const date = `${year}-${String(month === 0 ? 12 : month).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      days.push({ date, dayNum: d, inMonth: false, isToday: date === this.today, saleCount: salesByDate.get(date) ?? 0 });
    }

    // Current month
    for (let d = 1; d <= daysInMonth; d++) {
      const date = `${year}-${String(month + 1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      days.push({ date, dayNum: d, inMonth: true, isToday: date === this.today, saleCount: salesByDate.get(date) ?? 0 });
    }

    // Trailing days (fill to 6 rows = 42 cells)
    const rem = 42 - days.length;
    const nextMonth = month === 11 ? 1 : month + 2;
    const nextYear  = month === 11 ? year + 1 : year;
    for (let d = 1; d <= rem; d++) {
      const date = `${nextYear}-${String(nextMonth).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      days.push({ date, dayNum: d, inMonth: false, isToday: date === this.today, saleCount: salesByDate.get(date) ?? 0 });
    }

    return days;
  });

  ngOnInit(): void {
    const params = this.store.searchParams();
    if (params.lat && params.lng) {
      this.weather.loadForecast(params.lat, params.lng);
    }
  }

  prevMonth(): void {
    this.calState.update(s => s === 'prev' ? 'prev2' : 'prev');
    if (this.currentMonth() === 0) {
      this.currentMonth.set(11);
      this.currentYear.update(y => y - 1);
    } else {
      this.currentMonth.update(m => m - 1);
    }
  }

  nextMonth(): void {
    this.calState.update(s => s === 'next' ? 'next2' : 'next');
    if (this.currentMonth() === 11) {
      this.currentMonth.set(0);
      this.currentYear.update(y => y + 1);
    } else {
      this.currentMonth.update(m => m + 1);
    }
  }

  exportICS(): void {
    const sales = this.store.sales().filter(s => s.startDate);
    if (sales.length === 0) return;

    const esc = (s: string) => s.replace(/[,;\\]/g, '\\$&').replace(/\n/g, '\\n');

    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0',
      'PRODID:-//Yardly//Yard Sale Finder//EN', 'CALSCALE:GREGORIAN',
      ...sales.flatMap(s => [
        'BEGIN:VEVENT',
        `UID:${s.id}@yardly`,
        `DTSTART;VALUE=DATE:${s.startDate.replace(/-/g, '')}`,
        `DTEND;VALUE=DATE:${(s.endDate ?? s.startDate).replace(/-/g, '')}`,
        `SUMMARY:${esc(s.title ?? 'Yard Sale')}`,
        `LOCATION:${esc(s.address)}`,
        ...(s.description ? [`DESCRIPTION:${esc(s.description.substring(0, 200))}`] : []),
        'END:VEVENT',
      ]),
      'END:VCALENDAR',
    ];

    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob),
      download: 'yard-sales.ics',
    });
    a.click();
    URL.revokeObjectURL(a.href);
  }

  selectDay(day: CalendarDay): void {
    if (!day.inMonth || day.saleCount === 0) return;
    const current = this.store.selectedCalendarDate();
    this.store.selectedCalendarDate.set(current === day.date ? null : day.date);
  }

  isSelected(day: CalendarDay): boolean {
    return this.store.selectedCalendarDate() === day.date;
  }

  formatSelectedDate(date: string): string {
    return new Date(date + 'T12:00:00').toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric'
    });
  }
}
