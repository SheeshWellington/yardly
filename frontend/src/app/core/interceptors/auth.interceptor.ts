import { HttpInterceptorFn, HttpRequest, HttpHandlerFn, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, switchMap, throwError } from 'rxjs';
import { HttpClient } from '@angular/common/http';

function isOwnApi(url: string): boolean {
  return url.startsWith('/api') || url.startsWith(window.location.origin + '/api');
}

export const authInterceptor: HttpInterceptorFn = (req: HttpRequest<unknown>, next: HttpHandlerFn) => {
  const router = inject(Router);
  const http = inject(HttpClient);

  // Only attach credentials to our own API — external services (Nominatim, tiles)
  // return Access-Control-Allow-Origin: * which browsers reject with credentials.
  if (!isOwnApi(req.url)) {
    return next(req);
  }

  const withCreds = req.clone({ withCredentials: true });

  return next(withCreds).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401 && !req.url.includes('/api/auth/')) {
        return http.post('/api/auth/refresh', {}, { withCredentials: true }).pipe(
          switchMap(() => next(withCreds)),
          catchError(() => {
            router.navigate(['/login']);
            return throwError(() => err);
          }),
        );
      }
      return throwError(() => err);
    }),
  );
};
