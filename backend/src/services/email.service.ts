import { config } from '../config';
import { Sale } from '../types/sale.types';

interface SavedSearch {
  id: string;
  label: string;
  lat: number;
  lng: number;
  radius: number;
}

function buildHtml(savedSearch: SavedSearch, newSales: Sale[]): string {
  const saleRows = newSales.slice(0, 10).map(s => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #e5e7eb;">
        <a href="${s.sourceUrl}" style="color:#2d6a4f;font-weight:600;text-decoration:none;">${s.title}</a><br>
        <span style="color:#6b7280;font-size:13px;">${s.address}</span><br>
        <span style="color:#9ca3af;font-size:12px;">${s.startDate}${s.endDate && s.endDate !== s.startDate ? ' – ' + s.endDate : ''} · ${s.distance} mi away</span>
      </td>
    </tr>
  `).join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#f9fafb;margin:0;padding:20px;">
  <div style="max-width:540px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;box-shadow:0 1px 8px rgba(0,0,0,.08);">
    <h2 style="color:#111;margin:0 0 4px;">${newSales.length} new sale${newSales.length > 1 ? 's' : ''} near ${savedSearch.label}</h2>
    <p style="color:#6b7280;margin:0 0 20px;font-size:14px;">Within ${savedSearch.radius} miles of your saved search.</p>
    <table style="width:100%;border-collapse:collapse;">${saleRows}</table>
    ${newSales.length > 10 ? `<p style="color:#9ca3af;font-size:13px;margin-top:12px;">…and ${newSales.length - 10} more.</p>` : ''}
    <p style="margin-top:24px;font-size:12px;color:#9ca3af;">You received this because you have saved searches in Yardly. <a href="#" style="color:#9ca3af;">Manage alerts</a></p>
  </div>
</body>
</html>`;
}

export async function sendSaleAlert(to: string, savedSearch: SavedSearch, newSales: Sale[]): Promise<void> {
  if (!config.resend.apiKey) return;

  const { Resend } = await import('resend');
  const resend = new Resend(config.resend.apiKey);

  await resend.emails.send({
    from: config.resend.from,
    to,
    subject: `${newSales.length} new yard sale${newSales.length > 1 ? 's' : ''} near ${savedSearch.label}`,
    html: buildHtml(savedSearch, newSales),
  });
}
