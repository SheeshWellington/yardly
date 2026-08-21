import { Injectable } from '@angular/core';
import { Observable, from } from 'rxjs';

export interface Coords { lat: number; lng: number; }

@Injectable({ providedIn: 'root' })
export class GeolocationService {
  getCurrentPosition(): Observable<Coords> {
    return new Observable(observer => {
      if (!navigator.geolocation) {
        observer.error(new Error('Geolocation is not supported by this browser.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        position => {
          observer.next({ lat: position.coords.latitude, lng: position.coords.longitude });
          observer.complete();
        },
        error => observer.error(error),
        { timeout: 10000, maximumAge: 60000 }
      );
    });
  }
}
