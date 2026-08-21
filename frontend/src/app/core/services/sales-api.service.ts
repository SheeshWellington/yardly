import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { Sale } from '../models/sale.model';
import { SearchParams } from '../models/search-params.model';
import { environment } from '../../../environments/environment';

export interface SalesResponse {
  sales: Sale[];
  errors: string[];
}

@Injectable({ providedIn: 'root' })
export class SalesApiService {
  private readonly baseUrl = environment.apiBaseUrl;

  constructor(private http: HttpClient) {}

  getSales(params: SearchParams, disabledSources?: string[], noCache = false): Observable<SalesResponse> {
    let httpParams = new HttpParams()
      .set('lat', params.lat.toString())
      .set('lng', params.lng.toString())
      .set('radius', params.radius.toString());

    if (params.startDate) httpParams = httpParams.set('startDate', params.startDate);
    if (params.endDate) httpParams = httpParams.set('endDate', params.endDate);
    if (params.type) httpParams = httpParams.set('type', params.type);
    if (params.keywords) httpParams = httpParams.set('keywords', params.keywords);
    if (disabledSources?.length) httpParams = httpParams.set('disabledSources', disabledSources.join(','));
    if (noCache) httpParams = httpParams.set('noCache', '1');

    return this.http.get<SalesResponse>(`${this.baseUrl}/sales`, { params: httpParams });
  }
}
