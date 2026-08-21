import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { SearchStore } from '../../state/search.store';
import { SaleCardComponent } from '../sale-card/sale-card.component';
import { EmptyStateComponent } from '../../../../shared/components/empty-state/empty-state.component';
import { RouteBarComponent } from '../route-bar/route-bar.component';
import { Sale } from '../../../../core/models/sale.model';

@Component({
  selector: 'app-results-list',
  standalone: true,
  imports: [
    CommonModule,
    MatIconModule,
    SaleCardComponent,
    EmptyStateComponent,
    RouteBarComponent,
  ],
  templateUrl: './results-list.component.html',
  styleUrls: ['./results-list.component.scss'],
})
export class ResultsListComponent {
  @Input() store!: SearchStore;

  readonly skeletons = Array(7).fill(null);

  onCardClick(sale: Sale): void {
    this.store.selectSale(sale.id);
  }

  onCardHover(id: string | null): void {
    this.store.hoverSale(id);
  }
}
