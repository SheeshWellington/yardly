import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, catchError, of } from 'rxjs';
import { Coords } from './geolocation.service';

interface NominatimResult {
  lat: string;
  lon: string;
  display_name: string;
}

export interface GeoSuggestion {
  label: string;
  lat: number;
  lng: number;
}

@Injectable({ providedIn: 'root' })
export class GeocodingService {
  private readonly baseUrl = 'https://nominatim.openstreetmap.org';
  private readonly headers = {
    'User-Agent': 'YardSaleFinder/1.0',
    'Accept': 'application/json',
  };

  constructor(private http: HttpClient) {}

  search(query: string): Observable<Coords | null> {
    return this.http.get<NominatimResult[]>(`${this.baseUrl}/search`, {
      params: { q: query, format: 'json', limit: '1' },
      headers: this.headers,
    }).pipe(
      map(results => results.length > 0
        ? { lat: parseFloat(results[0].lat), lng: parseFloat(results[0].lon) }
        : null
      ),
      catchError(() => of(null))
    );
  }

  suggest(query: string): Observable<GeoSuggestion[]> {
    if (!query || query.trim().length < 2) return of([]);
    return this.http.get<GeoSuggestion[]>('/api/geocode/suggest', {
      params: { q: query.trim() },
    }).pipe(
      catchError(() => of([]))
    );
  }

  reverseGeocode(lat: number, lng: number): Observable<string | null> {
    return this.http.get<{ display_name: string }>(`${this.baseUrl}/reverse`, {
      params: { lat: lat.toString(), lon: lng.toString(), format: 'json' },
      headers: this.headers,
    }).pipe(
      map(r => r.display_name || null),
      catchError(() => of(null))
    );
  }

}
