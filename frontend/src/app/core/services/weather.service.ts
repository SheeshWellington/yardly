import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

export interface DayForecast {
  code: number;
  high: number;
}

function wmoIcon(code: number): string {
  if (code <= 1)  return '☀️';
  if (code <= 3)  return '⛅';
  if (code <= 48) return '🌫️';
  if (code <= 67) return '🌧️';
  if (code <= 77) return '❄️';
  if (code <= 82) return '🌦️';
  return '⛈️';
}

@Injectable({ providedIn: 'root' })
export class WeatherService {
  private http = inject(HttpClient);

  private _forecast = signal<Map<string, DayForecast>>(new Map());
  private lastLat: number | null = null;
  private lastLng: number | null = null;
  private lastFetchMs = 0;
  private readonly TTL_MS = 5 * 60 * 1000;

  readonly forecast = this._forecast.asReadonly();

  async loadForecast(lat: number, lng: number): Promise<void> {
    const now = Date.now();
    const sameLocation = this.lastLat !== null &&
      Math.abs(this.lastLat - lat) < 0.01 && Math.abs((this.lastLng ?? 999) - lng) < 0.01;
    if (sameLocation && now - this.lastFetchMs < this.TTL_MS) return;

    try {
      const data = await firstValueFrom(
        this.http.get<{
          daily: { time: string[]; temperature_2m_max: number[]; weathercode: number[] };
        }>('https://api.open-meteo.com/v1/forecast', {
          params: {
            latitude: lat,
            longitude: lng,
            daily: 'temperature_2m_max,weathercode',
            temperature_unit: 'fahrenheit',
            timezone: 'auto',
            forecast_days: '14',
          },
        })
      );

      const map = new Map<string, DayForecast>();
      const { time, temperature_2m_max, weathercode } = data.daily;
      for (let i = 0; i < time.length; i++) {
        map.set(time[i], { code: weathercode[i], high: Math.round(temperature_2m_max[i]) });
      }
      this._forecast.set(map);
      this.lastLat = lat;
      this.lastLng = lng;
      this.lastFetchMs = now;
    } catch {
      // non-fatal
    }
  }

  getDay(date: string): DayForecast | null {
    return this._forecast().get(date) ?? null;
  }

  icon(code: number): string {
    return wmoIcon(code);
  }
}
