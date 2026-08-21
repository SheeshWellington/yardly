import { Component, inject, signal, Output, EventEmitter, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { MatIconModule } from '@angular/material/icon';
import { modalAnimation, backdropAnimation } from '../../../../shared/animations';

type SaleType = 'garage' | 'estate' | 'moving' | 'multi-family' | 'other';

const SALE_TYPES: { value: SaleType; label: string }[] = [
  { value: 'garage',       label: 'Garage Sale' },
  { value: 'estate',       label: 'Estate Sale' },
  { value: 'moving',       label: 'Moving Sale' },
  { value: 'multi-family', label: 'Multi-Family' },
  { value: 'other',        label: 'Other' },
];

interface Submission {
  id: string;
  title: string;
  address: string;
  startDate: string;
  endDate?: string;
  saleType: string;
  description: string;
  imageUrl?: string;
  createdAt: number;
}

@Component({
  selector: 'app-my-listings',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule],
  templateUrl: './my-listings.component.html',
  styleUrls: ['./my-listings.component.scss'],
  animations: [modalAnimation, backdropAnimation],
})
export class MyListingsComponent implements OnInit {
  private http = inject(HttpClient);

  @Output() closed = new EventEmitter<void>();
  @Output() changed = new EventEmitter<void>();

  readonly saleTypes = SALE_TYPES;

  submissions = signal<Submission[]>([]);
  loadingList = signal(true);
  listError = signal('');

  editingId = signal<string | null>(null);
  editTitle = '';
  editAddress = '';
  editStartDate = '';
  editEndDate = '';
  editSaleType: SaleType = 'garage';
  editDescription = '';
  editImageUrl = '';
  editLoading = signal(false);
  editError = signal('');

  confirmDeleteId = signal<string | null>(null);
  deleteLoading = signal(false);

  get today(): string {
    return new Date().toISOString().substring(0, 10);
  }

  ngOnInit(): void {
    this.load();
  }

  private load(): void {
    this.loadingList.set(true);
    this.listError.set('');
    this.http.get<{ submissions: Submission[] }>('/api/user/submissions').subscribe({
      next: r => { this.submissions.set(r.submissions); this.loadingList.set(false); },
      error: () => { this.listError.set('Failed to load your listings.'); this.loadingList.set(false); },
    });
  }

  startEdit(s: Submission): void {
    this.editingId.set(s.id);
    this.editTitle = s.title;
    this.editAddress = s.address;
    this.editStartDate = s.startDate;
    this.editEndDate = s.endDate ?? '';
    this.editSaleType = s.saleType as SaleType;
    this.editDescription = s.description;
    this.editImageUrl = s.imageUrl ?? '';
    this.editError.set('');
  }

  cancelEdit(): void {
    this.editingId.set(null);
    this.editError.set('');
  }

  saveEdit(): void {
    if (!this.editTitle.trim() || !this.editAddress.trim() || !this.editStartDate) return;
    this.editLoading.set(true);
    this.editError.set('');
    const id = this.editingId()!;
    this.http.put(`/api/user/submissions/${id}`, {
      title:       this.editTitle.trim(),
      address:     this.editAddress.trim(),
      startDate:   this.editStartDate,
      endDate:     this.editEndDate || undefined,
      saleType:    this.editSaleType,
      description: this.editDescription.trim(),
      imageUrl:    this.editImageUrl.trim() || undefined,
    }).subscribe({
      next: () => {
        this.editLoading.set(false);
        this.editingId.set(null);
        this.load();
        this.changed.emit();
      },
      error: err => {
        this.editError.set(err?.error?.error ?? 'Failed to save. Please try again.');
        this.editLoading.set(false);
      },
    });
  }

  requestDelete(id: string): void {
    this.confirmDeleteId.set(id);
  }

  cancelDelete(): void {
    this.confirmDeleteId.set(null);
  }

  confirmDelete(): void {
    const id = this.confirmDeleteId()!;
    this.deleteLoading.set(true);
    this.http.delete(`/api/user/submissions/${id}`).subscribe({
      next: () => {
        this.deleteLoading.set(false);
        this.confirmDeleteId.set(null);
        this.load();
        this.changed.emit();
      },
      error: () => {
        this.deleteLoading.set(false);
        this.confirmDeleteId.set(null);
      },
    });
  }

  formatDate(d: string): string {
    return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  close(): void { this.closed.emit(); }
}
