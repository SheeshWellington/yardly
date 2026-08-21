import {
  Component, Input, ViewChild, ElementRef, AfterViewInit, OnDestroy, inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Map as MLMap, NavigationControl, GeoJSONSource, Popup, LngLatBounds } from 'maplibre-gl';
import { SearchStore } from '../../state/search.store';
import { Sale } from '../../../../core/models/sale.model';
import { ThemeService } from '../../../../core/services/theme.service';
import { effect, Injector, runInInjectionContext } from '@angular/core';

const TYPE_COLORS: Record<string, string> = {
  garage: '#1976D2',
  estate: '#7B1FA2',
  moving: '#E64A19',
  'multi-family': '#00796B',
  other: '#757575',
};

const TYPE_LABELS: Record<string, string> = {
  garage: 'Garage Sale',
  estate: 'Estate Sale',
  moving: 'Moving Sale',
  'multi-family': 'Multi-Family',
  other: 'Other',
};

// Canvas-animated pulsing dot — renders directly on the GL canvas so it's
// guaranteed visible regardless of CSS/DOM stacking issues.
function makePulsingDot(map: MLMap) {
  const SIZE = 90;
  return {
    width: SIZE,
    height: SIZE,
    data: new Uint8Array(SIZE * SIZE * 4),
    ctx: null as CanvasRenderingContext2D | null,

    onAdd() {
      const canvas = document.createElement('canvas');
      canvas.width = SIZE;
      canvas.height = SIZE;
      this.ctx = canvas.getContext('2d');
    },

    render(): boolean {
      const ctx = this.ctx;
      if (!ctx) return false;

      const t = (performance.now() % 1800) / 1800;
      const cx = SIZE / 2;
      const dotR = SIZE * 0.17;           // inner solid dot radius
      const maxPulseR = SIZE * 0.44;      // outer pulse ring max radius

      ctx.clearRect(0, 0, SIZE, SIZE);

      // Expanding pulse ring
      const pulseR = dotR + (maxPulseR - dotR) * t;
      ctx.beginPath();
      ctx.arc(cx, cx, pulseR, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(26, 115, 232, ${0.55 * (1 - t)})`;
      ctx.fill();

      // White halo around the dot
      ctx.beginPath();
      ctx.arc(cx, cx, dotR + 3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      // Solid blue dot
      ctx.beginPath();
      ctx.arc(cx, cx, dotR, 0, Math.PI * 2);
      ctx.fillStyle = '#1A73E8';
      ctx.fill();

      this.data = new Uint8Array(ctx.getImageData(0, 0, SIZE, SIZE).data.buffer);
      map.triggerRepaint();
      return true;
    },
  };
}

@Component({
  selector: 'app-map-view',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './map-view.component.html',
  styleUrls: ['./map-view.component.scss'],
})
export class MapViewComponent implements AfterViewInit, OnDestroy {
  @Input() store!: SearchStore;
  @ViewChild('mapContainer') mapContainer!: ElementRef<HTMLDivElement>;

  readonly theme = inject(ThemeService);
  readonly legendItems = Object.entries(TYPE_LABELS).map(([type, label]) => ({
    label,
    color: TYPE_COLORS[type],
  }));
  private map?: MLMap;
  private popup = new Popup({ closeButton: false, closeOnClick: false, maxWidth: '240px', anchor: 'bottom', offset: 14 });

  constructor(private injector: Injector) {}

  ngAfterViewInit(): void {
    this.map = new MLMap({
      container: this.mapContainer.nativeElement,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [-98.5795, 39.8283],
      zoom: 4,
    });

    this.map.addControl(new NavigationControl(), 'top-right');

    this.map.on('load', () => {
      this.setupLayers();
      this.setupInteractions();
      this.updateMarkers(this.store.filteredSales());

      // Eagerly place dot if coords already known when map finishes loading
      const initParams = this.store.searchParams();
      this.setUserLocation(initParams.lat, initParams.lng);

      runInInjectionContext(this.injector, () => {
        effect(() => {
          const sales = this.store.filteredSales();
          this.updateMarkers(sales);
        });

        effect(() => {
          const sales = this.store.sales();
          if (!this.map || !this.map.loaded() || sales.length === 0) return;
          const bounds = new LngLatBounds();
          sales.forEach(s => bounds.extend([s.lng, s.lat]));
          this.map.fitBounds(bounds, { padding: 60, maxZoom: 14, duration: 800 });
        });

        effect(() => {
          const params = this.store.searchParams();
          if (params.lat && params.lng && this.map) {
            this.map.jumpTo({
              center: [params.lng, params.lat],
              zoom: this.radiusToZoom(params.radius),
            });
          }
        });

        // User location dot — reacts to store coords (set from GPS on app init)
        effect(() => {
          const { lat, lng } = this.store.searchParams();
          this.setUserLocation(lat, lng);
        });

        effect(() => {
          const sale = this.store.selectedSale();
          if (sale && this.map) {
            this.map.flyTo({ center: [sale.lng, sale.lat], zoom: 15, duration: 600 });
          }
        });

        effect(() => {
          const hoveredId = this.store.hoveredSaleId();
          if (this.map?.isStyleLoaded()) {
            this.map.setPaintProperty('sales-circles', 'circle-color', [
              'case',
              ['==', ['get', 'id'], hoveredId || ''],                       '#F57F17',
              ['==', ['get', 'id'], this.store.selectedSaleId() || ''],     '#F57F17',
              ['match', ['get', 'saleType'],
                'garage',       '#1976D2',
                'estate',       '#7B1FA2',
                'moving',       '#E64A19',
                'multi-family', '#00796B',
                                '#757575',
              ],
            ]);
          }
        });

        effect(() => {
          const sales = this.store.routeSales();
          const params = this.store.searchParams();
          this.updateRoute(sales, params.lat, params.lng);
        });
      });
    });
  }

  private setupLayers(): void {
    if (!this.map) return;

    // Animated pulsing dot image — rendered directly on the GL canvas
    this.map.addImage('user-dot', makePulsingDot(this.map), { pixelRatio: 2 });

    this.map.addSource('sales', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
      cluster: true,
      clusterMaxZoom: 13,
      clusterRadius: 50,
    });

    this.map.addLayer({
      id: 'clusters',
      type: 'circle',
      source: 'sales',
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': '#2E7D32',
        'circle-radius': ['step', ['get', 'point_count'], 18, 10, 24, 50, 30],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#fff',
        'circle-opacity': 0.85,
      },
    });

    this.map.addLayer({
      id: 'cluster-count',
      type: 'symbol',
      source: 'sales',
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-size': 12,
        'text-font': ['Open Sans Bold'],
      },
      paint: { 'text-color': '#fff' },
    });

    this.map.addLayer({
      id: 'sales-circles',
      type: 'circle',
      source: 'sales',
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-radius': 10,
        'circle-color': [
          'match', ['get', 'saleType'],
          'garage',       '#1976D2',
          'estate',       '#7B1FA2',
          'moving',       '#E64A19',
          'multi-family', '#00796B',
          /* other */     '#757575',
        ],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#fff',
      },
    });

    this.map.addLayer({
      id: 'sales-hover-ring',
      type: 'circle',
      source: 'sales',
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-radius': 16,
        'circle-color': 'transparent',
        'circle-stroke-width': 2,
        'circle-stroke-color': '#F57F17',
        'circle-stroke-opacity': 0,
      },
    });

    // Route line — below sale circles so pins render on top
    this.map.addSource('route-line', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    this.map.addLayer({
      id: 'route-line', type: 'line', source: 'route-line',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#F57F17', 'line-width': 3.5, 'line-opacity': 0.85 },
    }, 'clusters');

    // Numbered route stop markers
    this.map.addSource('route-stops', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    this.map.addLayer({
      id: 'route-stops-bg', type: 'circle', source: 'route-stops',
      paint: { 'circle-radius': 13, 'circle-color': '#F57F17', 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' },
    });
    this.map.addLayer({
      id: 'route-stops-label', type: 'symbol', source: 'route-stops',
      layout: { 'text-field': ['get', 'stopNumber'], 'text-size': 11, 'text-font': ['Open Sans Bold'], 'text-allow-overlap': true },
      paint: { 'text-color': '#fff' },
    });

    // User location — symbol layer using the animated canvas image
    this.map.addSource('user-location', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    this.map.addLayer({
      id: 'user-location-dot',
      type: 'symbol',
      source: 'user-location',
      layout: {
        'icon-image': 'user-dot',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
  }

  private setUserLocation(lat: number, lng: number): void {
    const source = this.map?.getSource('user-location') as GeoJSONSource | undefined;
    if (!source) return;
    if (!lat || !lng) {
      source.setData({ type: 'FeatureCollection', features: [] });
      return;
    }
    source.setData({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties: {} }],
    });
  }

  private setupInteractions(): void {
    if (!this.map) return;

    this.map.on('click', 'sales-circles', e => {
      const feature = e.features?.[0];
      if (!feature) return;
      this.popup.remove();
      this.store.selectSale(feature.properties?.['id'] as string);
    });

    this.map.on('click', 'clusters', e => {
      const feature = e.features?.[0];
      if (!feature) return;
      const clusterId = feature.properties?.['cluster_id'] as number;
      const source = this.map?.getSource('sales') as GeoJSONSource;
      source.getClusterExpansionZoom(clusterId).then(zoom => {
        if (!this.map) return;
        const coords = (feature.geometry as { type: string; coordinates: [number, number] }).coordinates;
        this.map.easeTo({ center: coords, zoom, duration: 400 });
      }).catch(() => {});
    });

    this.map.on('mouseenter', 'sales-circles', e => {
      if (!this.map) return;
      this.map.getCanvas().style.cursor = 'pointer';
      const feature = e.features?.[0];
      if (!feature) return;
      const p = feature.properties as Record<string, string>;
      const coords = (feature.geometry as { type: string; coordinates: [number, number] }).coordinates.slice() as [number, number];
      const typeColor = TYPE_COLORS[p['saleType']] || '#757575';
      const typeLabel = TYPE_LABELS[p['saleType']] || 'Sale';
      const date = this.formatPopupDate(p['startDate']);
      const imgHtml = p['image']
        ? `<img src="${p['image']}" style="width:calc(100% + 24px);height:90px;object-fit:cover;border-radius:6px 6px 0 0;display:block;margin:-10px -12px 10px;" />`
        : '';
      const title = p['title'].length > 44 ? p['title'].substring(0, 44) + '…' : p['title'];
      this.popup
        .setLngLat(coords)
        .setHTML(`
          <div style="font-family:Inter,sans-serif;padding:10px 12px;min-width:180px;">
            ${imgHtml}
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px;">
              <span style="background:${typeColor};color:#fff;font-size:10px;font-weight:700;padding:2px 7px;border-radius:10px;text-transform:uppercase;letter-spacing:.3px;">${typeLabel}</span>
            </div>
            <div style="font-size:13px;font-weight:600;color:#1a1a1a;line-height:1.3;margin-bottom:4px;">${title}</div>
            <div style="font-size:11px;color:#777;">${date}</div>
          </div>
        `)
        .addTo(this.map);
    });

    this.map.on('mouseleave', 'sales-circles', () => {
      if (this.map) this.map.getCanvas().style.cursor = '';
      this.popup.remove();
    });

    this.map.on('mouseenter', 'clusters', () => {
      if (this.map) this.map.getCanvas().style.cursor = 'pointer';
    });
    this.map.on('mouseleave', 'clusters', () => {
      if (this.map) this.map.getCanvas().style.cursor = '';
    });
  }

  private formatPopupDate(isoDate: string): string {
    if (!isoDate) return '';
    try {
      return new Date(isoDate + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    } catch {
      return isoDate;
    }
  }

  private updateMarkers(sales: Sale[]): void {
    const source = this.map?.getSource('sales') as GeoJSONSource | undefined;
    if (!source) return;
    source.setData({
      type: 'FeatureCollection',
      features: sales.map(sale => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [sale.lng, sale.lat] },
        properties: {
          id: sale.id,
          title: sale.title,
          address: sale.address,
          distance: sale.distance,
          saleType: sale.saleType,
          startDate: sale.startDate,
          image: sale.images?.[0] || '',
        },
      })),
    });
  }

  private radiusToZoom(radiusMiles: number): number {
    if (radiusMiles <= 2)  return 14;
    if (radiusMiles <= 5)  return 13;
    if (radiusMiles <= 10) return 12;
    if (radiusMiles <= 25) return 11;
    if (radiusMiles <= 50) return 10;
    return 9;
  }

  private async updateRoute(sales: Sale[], homeLat: number, homeLng: number): Promise<void> {
    const lineSource = this.map?.getSource('route-line') as GeoJSONSource | undefined;
    const stopsSource = this.map?.getSource('route-stops') as GeoJSONSource | undefined;
    if (!lineSource || !stopsSource) return;

    const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
    const hasHome = !!(homeLat && homeLng);

    if (sales.length === 0) {
      lineSource.setData(empty);
      stopsSource.setData(empty);
      this.store.setRouteStats(null);
      return;
    }

    stopsSource.setData({
      type: 'FeatureCollection',
      features: sales.map((s, i) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [s.lng, s.lat] },
        properties: { stopNumber: String(i + 1) },
      })),
    });

    const canRoute = hasHome ? sales.length >= 1 : sales.length >= 2;
    if (!canRoute) { lineSource.setData(empty); return; }

    const stopCoords = sales.map(s => `${s.lng},${s.lat}`).join(';');
    const coords = hasHome
      ? `${homeLng},${homeLat};${stopCoords};${homeLng},${homeLat}`
      : stopCoords;

    try {
      const res = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`
      );
      const data = await res.json() as {
        routes: Array<{ geometry: GeoJSON.Geometry; distance: number; duration: number }>;
      };
      const route = data.routes?.[0];
      if (!route) return;

      lineSource.setData({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', geometry: route.geometry, properties: {} }],
      });

      const miles = (route.distance * 0.000621371).toFixed(1);
      const mins = Math.round(route.duration / 60);
      this.store.setRouteStats({ distance: `${miles} mi`, duration: `${mins} min` });
    } catch {
      const fallbackCoords = hasHome
        ? [[homeLng, homeLat], ...sales.map(s => [s.lng, s.lat]), [homeLng, homeLat]]
        : sales.map(s => [s.lng, s.lat]);
      lineSource.setData({
        type: 'FeatureCollection',
        features: [{ type: 'Feature',
          geometry: { type: 'LineString', coordinates: fallbackCoords },
          properties: {} }],
      });
    }
  }

  ngOnDestroy(): void {
    this.popup.remove();
    this.map?.remove();
  }
}
