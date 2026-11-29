import PDFDocument from 'pdfkit';

export function createPdf(draw) {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({size: 'A4', margin: 50, bufferPages: true});
    const chunks = [];
    document.on('data', chunk => chunks.push(chunk));
    document.on('error', reject);
    document.on('end', () => resolve(Buffer.concat(chunks)));
    try {
      draw(document);
      document.end();
    } catch (error) {
      reject(error);
    }
  });
}

export function invoicePdf(invoice, lines, organization) {
  return createPdf(doc => {
    doc.fontSize(22).text(organization.Name || 'CityApp', {continued: true});
    doc.fontSize(17).text(`  ${invoice.DocumentType}`, {align: 'right'});
    doc.moveDown(0.5).fontSize(9).fillColor('#526071')
      .text([organization.AddLine1, organization.AddLine2, organization.City, organization.Country].filter(Boolean).join(', '))
      .text([organization.Email, organization.Phone].filter(Boolean).join(' · '));
    doc.moveDown().fillColor('#111827').fontSize(12).text(`Document: ${invoice.DocumentNumber}`)
      .text(`Date: ${new Date().toISOString().slice(0, 10)}`)
      .text(`Recipient: ${invoice.RecipientName || '—'}${invoice.RecipientEmail ? ` <${invoice.RecipientEmail}>` : ''}`);
    doc.moveDown().fontSize(10).fillColor('#111827');
    lines.forEach((line, index) => {
      if (doc.y > 700) doc.addPage();
      doc.text(`${index + 1}. ${String(line.Description || line.SourceType)}  —  ${invoice.Currency} ${Number(line.Amount).toFixed(2)}`);
    });
    doc.moveDown().fontSize(14).text(`Total: ${invoice.Currency} ${Number(invoice.Subtotal).toFixed(2)}`, {align: 'right'});
    doc.moveDown(2).fontSize(9).fillColor('#526071').text(`Created by ${invoice.CreatedBy || 'CityApp'}`);
  });
}

export function agreementPdf({name, documentNumber, content, values}) {
  const populated = content.replace(/\[([A-Za-z][A-Za-z0-9_]*)\]/g, (tag, key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key] ?? '') : tag
  );
  return createPdf(doc => {
    doc.fontSize(18).fillColor('#111827').text(name);
    doc.moveDown(0.5).fontSize(9).fillColor('#526071').text(`Agreement ${documentNumber}`);
    doc.moveDown().fontSize(11).fillColor('#111827').text(populated, {lineGap: 4});
  });
}
