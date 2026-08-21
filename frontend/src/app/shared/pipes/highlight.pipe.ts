import { Pipe, PipeTransform } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

@Pipe({ name: 'highlight', standalone: true })
export class HighlightPipe implements PipeTransform {
  constructor(private sanitizer: DomSanitizer) {}

  transform(text: string, keyword: string): SafeHtml {
    if (!keyword?.trim()) return text;
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const highlighted = text.replace(
      new RegExp(escaped, 'gi'),
      match => `<mark class="kw-highlight">${match}</mark>`
    );
    return this.sanitizer.bypassSecurityTrustHtml(highlighted);
  }
}
