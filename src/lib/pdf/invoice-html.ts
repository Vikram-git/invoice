import type { InvoiceRenderModel } from "./invoice-template-model";

function esc(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Generates exact CSS matching ExlAthena-Invoice-Template.xlsx ('Invoice' sheet):
 *   - A4 portrait (210mm x 297mm), 0.4in margins all around
 *   - Arial / metric-compatible Arimo
 *   - Column width proportions B..G = 6 : 40 : 11 : 14 : 15 : 18 (sum = 104)
 *   - Exact colours: #0A2540, #14B39A, #5A6B80, #C9D3DF, #F4F6F9
 *   - Exact point sizes & row heights (items 26pt, 8 ruled rows in standard mode)
 */
export const INVOICE_SHEET_CSS = `
  @page {
    size: A4 portrait;
    margin: 0.4in;
  }

  .exl-sheet-root, .exl-sheet-root * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }

  .exl-sheet-root {
    width: 7.468in;
    margin: 0 auto;
    background: #FFFFFF;
    color: #000000;
    font-family: Arial, Arimo, "Liberation Sans", sans-serif;
    font-size: 9pt;
    line-height: 1.22;
    position: relative;
  }

  .exl-watermark {
    position: absolute;
    top: 42%;
    left: 50%;
    transform: translate(-50%, -50%) rotate(-32deg);
    font-size: 54pt;
    font-weight: 700;
    color: rgba(10, 37, 64, 0.06);
    letter-spacing: 6pt;
    pointer-events: none;
    user-select: none;
    z-index: 0;
    white-space: nowrap;
  }

  .exl-grid {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    position: relative;
    z-index: 1;
  }

  /* Column proportions B:G = 6, 40, 11, 14, 15, 18 (sum = 104) */
  .exl-col-b { width: 5.769231%; }
  .exl-col-c { width: 38.461538%; }
  .exl-col-d { width: 10.576923%; }
  .exl-col-e { width: 13.461538%; }
  .exl-col-f { width: 14.423077%; }
  .exl-col-g { width: 17.307692%; }

  .exl-grid td, .exl-grid th {
    padding: 1.5pt 4pt;
    vertical-align: middle;
    overflow-wrap: break-word;
  }

  .exl-title {
    font-size: 20pt;
    font-weight: 700;
    color: #0A2540;
    text-align: right;
    height: 27pt;
    padding-right: 0 !important;
  }

  .exl-copy-label {
    font-size: 8pt;
    font-weight: 700;
    color: #5A6B80;
    text-align: right;
    height: 13.5pt;
    padding-right: 0 !important;
  }

  .exl-logo-cell {
    vertical-align: top !important;
    padding-left: 0 !important;
    padding-top: 0 !important;
  }

  .exl-logo-img {
    width: 1.6875in;
    height: 0.3542in;
    object-fit: contain;
    object-position: left top;
    display: block;
  }

  .exl-teal-rule td {
    height: 5.5pt;
    padding: 0 !important;
    border-bottom: 1.5pt solid #14B39A;
  }

  .exl-spacer-sm td { height: 9pt; padding: 0 !important; }
  .exl-spacer-md td { height: 11pt; padding: 0 !important; }
  .exl-spacer-lg td { height: 18pt; padding: 0 !important; }

  .exl-sec-heading {
    font-size: 9pt;
    font-weight: 700;
    color: #14B39A;
    height: 14pt;
    padding-left: 0 !important;
  }

  .exl-sec-heading-box {
    font-size: 9pt;
    font-weight: 700;
    color: #14B39A;
    height: 14pt;
    padding-left: 0 !important;
  }

  .exl-party-name {
    font-size: 10pt;
    font-weight: 700;
    color: #000000;
    height: 14pt;
    padding-left: 0 !important;
    padding-right: 8pt !important;
  }

  .exl-party-line {
    font-size: 9pt;
    font-weight: 400;
    color: #000000;
    height: 13.5pt;
    padding-left: 0 !important;
    padding-right: 8pt !important;
    white-space: pre-wrap;
  }

  .exl-box-label {
    font-size: 8.5pt;
    font-weight: 700;
    color: #5A6B80;
    background-color: #F4F6F9;
    border: 0.75pt solid #C9D3DF;
    height: 13.5pt;
    padding: 1.5pt 5pt !important;
  }

  .exl-box-val {
    font-size: 9pt;
    font-weight: 400;
    color: #000000;
    border: 0.75pt solid #C9D3DF;
    height: 13.5pt;
    padding: 1.5pt 5pt !important;
  }

  .exl-box-val-bold {
    font-weight: 700;
  }

  /* Items table */
  .exl-th {
    background-color: #0A2540;
    color: #FFFFFF;
    font-size: 9pt;
    font-weight: 700;
    height: 19pt;
    padding: 2pt 5pt !important;
  }

  .exl-item-row td {
    height: 24.5pt;
    vertical-align: top !important;
    padding-top: 3pt !important;
    padding-bottom: 2pt !important;
    border-bottom: 0.75pt solid #C9D3DF;
    font-size: 9pt;
    color: #000000;
  }

  .exl-item-num {
    color: #5A6B80 !important;
    text-align: center;
  }

  .exl-align-center { text-align: center; }
  .exl-align-right { text-align: right; }
  .exl-align-left { text-align: left; }

  /* Words & Totals */
  .exl-words-text {
    font-size: 9.5pt;
    font-weight: 700;
    color: #000000;
    vertical-align: top !important;
    padding-left: 0 !important;
    padding-right: 10pt !important;
    padding-top: 2pt !important;
  }

  .exl-tot-sub-lbl {
    font-size: 9pt;
    text-align: right;
    border-bottom: 0.75pt solid #C9D3DF;
    height: 14.5pt;
    padding-right: 6pt !important;
  }

  .exl-tot-sub-val {
    font-size: 9pt;
    text-align: right;
    border-bottom: 0.75pt solid #C9D3DF;
    height: 14.5pt;
  }

  .exl-tot-lbl {
    font-size: 9pt;
    text-align: right;
    height: 14pt;
    padding-right: 6pt !important;
  }

  .exl-tot-val {
    font-size: 9pt;
    text-align: right;
    height: 14pt;
  }

  .exl-tot-bar-lbl {
    background-color: #0A2540;
    color: #FFFFFF;
    font-size: 10pt;
    font-weight: 700;
    text-align: right;
    height: 17pt;
    padding-right: 6pt !important;
  }

  .exl-tot-bar-val {
    background-color: #0A2540;
    color: #FFFFFF;
    font-size: 10pt;
    font-weight: 700;
    text-align: right;
    height: 17pt;
  }

  /* Bank & Terms */
  .exl-bank-line {
    font-size: 9pt;
    color: #000000;
    height: 21pt;
    padding-left: 0 !important;
    padding-right: 8pt !important;
    white-space: pre-wrap;
  }

  .exl-bank-bold {
    font-weight: 700;
  }

  .exl-term-line {
    font-size: 8.5pt;
    color: #000000;
    height: 21pt;
    vertical-align: top !important;
    padding-left: 0 !important;
    padding-top: 1.5pt !important;
  }

  /* Declaration & Signature */
  .exl-for-company {
    font-size: 9.5pt;
    font-weight: 700;
    color: #0A2540;
    text-align: right;
    height: 14pt;
    padding-right: 0 !important;
  }

  .exl-decl-text {
    font-size: 8.5pt;
    color: #000000;
    vertical-align: top !important;
    padding-left: 0 !important;
    height: 17pt;
  }

  .exl-sig-space {
    height: 17pt;
  }

  .exl-sig-rule {
    height: 17pt;
    border-bottom: 0.75pt solid #5A6B80;
    text-align: right;
    vertical-align: bottom !important;
  }

  .exl-sig-img {
    max-height: 28pt;
    max-width: 120pt;
    object-fit: contain;
    display: inline-block;
  }

  .exl-sig-name {
    font-size: 9pt;
    font-weight: 700;
    color: #000000;
    text-align: right;
    height: 13.5pt;
    padding-right: 0 !important;
  }

  .exl-sig-role {
    font-size: 8.5pt;
    color: #5A6B80;
    text-align: right;
    height: 13pt;
    padding-right: 0 !important;
  }

  /* Footer */
  .exl-footer-1 {
    border-top: 0.75pt solid #C9D3DF;
    font-size: 8pt;
    font-weight: 700;
    color: #0A2540;
    text-align: center;
    height: 13.5pt;
    padding-top: 3pt !important;
    white-space: pre-wrap;
  }

  .exl-footer-2 {
    font-size: 7.5pt;
    color: #5A6B80;
    text-align: center;
    height: 12pt;
    white-space: pre-wrap;
  }

  /* Phase 5 Extended Blocks (only rendered when extended features are active) */
  .exl-einv-bar {
    border: 0.75pt solid #C9D3DF;
    background: #F4F6F9;
    padding: 4pt 6pt;
    margin-bottom: 6pt;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 8pt;
  }

  .exl-hsn-schedule {
    width: 100%;
    border-collapse: collapse;
    margin-top: 6pt;
    font-size: 8pt;
  }

  .exl-hsn-schedule th {
    background: #F4F6F9;
    color: #0A2540;
    border: 0.75pt solid #C9D3DF;
    padding: 2pt 4pt;
    font-weight: 700;
  }

  .exl-hsn-schedule td {
    border: 0.75pt solid #C9D3DF;
    padding: 2pt 4pt;
  }

  @media print {
    body { margin: 0; background: #FFFFFF; }
    .exl-item-row { break-inside: avoid; }
  }
`;

export function renderInvoiceBodyMarkup(m: InvoiceRenderModel): string {
  const fromLines = [
    m.issuer.addressLine1,
    m.issuer.addressLine2,
    m.fromStateLine,
    m.fromGstinLine,
    m.fromPanCinLine,
    m.fromContactLine
  ];

  const billToLines = [
    m.customer.addressLine1,
    m.customer.addressLine2 || "",
    m.customer.addressLine3 || "",
    m.billToStateLine,
    m.billToGstinLine,
    m.billToPanLine
  ];

  // Standard 8-row ruled layout vs >8 lines extended layout
  const totalItemSlots = m.isExtendedLayout
    ? Math.max(8, m.lines.length)
    : 8;

  const itemRowsHtml: string[] = [];
  for (let idx = 0; idx < totalItemSlots; idx++) {
    const line = m.lines[idx];
    if (line) {
      const descExtra =
        m.isExtendedLayout && (line.discountFormatted || m.hasMixedTaxRates)
          ? `<div style="font-size:7.5pt;color:#5A6B80;margin-top:1pt;">${
              line.discountFormatted ? `Less discount: ${esc(line.discountFormatted)}  ` : ""
            }${m.hasMixedTaxRates ? `GST: ${esc(line.taxRateFormatted)}` : ""}</div>`
          : "";
      itemRowsHtml.push(`
        <tr class="exl-item-row">
          <td class="exl-item-num">${line.lineNumber}</td>
          <td class="exl-align-left">${esc(line.description)}${descExtra}</td>
          <td class="exl-align-center">${esc(line.sacOrHsnCode)}</td>
          <td class="exl-align-center">${esc(line.qtyFormatted)}</td>
          <td class="exl-align-right">${esc(line.rateFormatted)}</td>
          <td class="exl-align-right">${esc(line.amountFormatted)}</td>
        </tr>
      `);
    } else {
      itemRowsHtml.push(`
        <tr class="exl-item-row">
          <td class="exl-item-num"></td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
        </tr>
      `);
    }
  }

  // Tax rows R35 & R36 matching workbook exact row count in standard mode
  let taxRow1Lbl = "";
  let taxRow1Val = "";
  let taxRow2Lbl = "";
  let taxRow2Val = "";

  if (m.cgstRow && m.sgstRow) {
    taxRow1Lbl = m.cgstRow.label;
    taxRow1Val = m.cgstRow.value;
    taxRow2Lbl = m.sgstRow.label;
    taxRow2Val = m.sgstRow.value;
  } else if (m.igstRow) {
    taxRow1Lbl = m.igstRow.label;
    taxRow1Val = m.igstRow.value;
  }

  const watermarkHtml = m.isCancelledWatermark
    ? `<div class="exl-watermark">CANCELLED</div>`
    : m.isDraftWatermark
      ? `<div class="exl-watermark">DRAFT</div>`
      : "";

  const eInvoiceHtml = m.eInvoice
    ? `
      <div class="exl-einv-bar">
        <div>
          <div><strong>IRN:</strong> ${esc(m.eInvoice.irn)}</div>
          <div><strong>Ack No.:</strong> ${esc(m.eInvoice.ackNo)} &nbsp;·&nbsp; <strong>Ack Date:</strong> ${esc(m.eInvoice.ackDateFormatted)}</div>
        </div>
        ${
          m.eInvoice.qrDataUri
            ? `<img src="${m.eInvoice.qrDataUri}" alt="Signed E-Invoice QR" style="width:0.72in;height:0.72in;" />`
            : ""
        }
      </div>
    `
    : "";

  const hsnScheduleHtml =
    m.isExtendedLayout && m.hasMixedTaxRates && m.hsnBreakup.length > 0
      ? `
        <tr>
          <td colspan="6" style="padding:4pt 0 !important;">
            <table class="exl-hsn-schedule">
              <thead>
                <tr>
                  <th class="exl-align-left">${esc(m.codeColumnHeader)}</th>
                  <th class="exl-align-center">GST Rate</th>
                  <th class="exl-align-right">Taxable</th>
                  <th class="exl-align-right">CGST</th>
                  <th class="exl-align-right">SGST</th>
                  <th class="exl-align-right">IGST</th>
                  <th class="exl-align-right">Total Tax</th>
                </tr>
              </thead>
              <tbody>
                ${m.hsnBreakup
                  .map(
                    (b) => `
                  <tr>
                    <td>${esc(b.code)}</td>
                    <td class="exl-align-center">${esc(b.rateLabel)}</td>
                    <td class="exl-align-right">${esc(b.taxable)}</td>
                    <td class="exl-align-right">${esc(b.cgst)}</td>
                    <td class="exl-align-right">${esc(b.sgst)}</td>
                    <td class="exl-align-right">${esc(b.igst)}</td>
                    <td class="exl-align-right">${esc(b.totalTax)}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </td>
        </tr>
      `
      : "";

  return `
    <div class="exl-sheet-root">
      ${watermarkHtml}
      ${eInvoiceHtml}
      <table class="exl-grid">
        <colgroup>
          <col class="exl-col-b" />
          <col class="exl-col-c" />
          <col class="exl-col-d" />
          <col class="exl-col-e" />
          <col class="exl-col-f" />
          <col class="exl-col-g" />
        </colgroup>
        <tbody>
          <!-- R2 & R3: Header Logo + Title + Copy Label -->
          <tr>
            <td colspan="3" rowspan="2" class="exl-logo-cell">
              ${
                m.logoDataUri
                  ? `<img src="${m.logoDataUri}" alt="${esc(m.issuer.legalName)}" class="exl-logo-img" />`
                  : `<div style="font-size:15pt;font-weight:700;color:#0A2540;">${esc(m.issuer.legalName)}</div>`
              }
            </td>
            <td colspan="3" class="exl-title">${esc(m.title)}</td>
          </tr>
          <tr>
            <td colspan="3" class="exl-copy-label">${esc(m.copyLabel)}</td>
          </tr>

          <!-- R4: Medium Teal Rule -->
          <tr class="exl-teal-rule"><td colspan="6"></td></tr>
          <tr class="exl-spacer-sm"><td colspan="6"></td></tr>

          <!-- R6: From + Invoice details -->
          <tr>
            <td colspan="3" class="exl-sec-heading">From</td>
            <td colspan="3" class="exl-sec-heading-box">Invoice details</td>
          </tr>
          <!-- R7..R13 -->
          <tr>
            <td colspan="3" class="exl-party-name">${esc(m.issuer.legalName)}</td>
            <td class="exl-box-label">${esc(m.detailRows[0]?.label)}</td>
            <td colspan="2" class="exl-box-val exl-box-val-bold">${esc(m.detailRows[0]?.value)}</td>
          </tr>
          ${[0, 1, 2, 3, 4, 5]
            .map((i) => {
              const dr = m.detailRows[i + 1];
              return `
                <tr>
                  <td colspan="3" class="exl-party-line">${esc(fromLines[i])}</td>
                  <td class="exl-box-label">${esc(dr?.label)}</td>
                  <td colspan="2" class="exl-box-val">${esc(dr?.value)}</td>
                </tr>
              `;
            })
            .join("")}

          <tr class="exl-spacer-sm"><td colspan="6"></td></tr>

          <!-- R15: Bill to + Supply -->
          <tr>
            <td colspan="3" class="exl-sec-heading">Bill to</td>
            <td colspan="3" class="exl-sec-heading-box">Supply</td>
          </tr>
          <!-- R16 -->
          <tr>
            <td colspan="3" class="exl-party-name">${esc(m.customer.legalName)}</td>
            <td class="exl-box-label">${esc(m.supplyRows[0]?.label)}</td>
            <td colspan="2" class="exl-box-val">${esc(m.supplyRows[0]?.value)}</td>
          </tr>
          <!-- R17..R19 -->
          ${[0, 1, 2]
            .map((i) => {
              const sr = m.supplyRows[i + 1];
              return `
                <tr>
                  <td colspan="3" class="exl-party-line">${esc(billToLines[i])}</td>
                  <td class="exl-box-label">${esc(sr?.label)}</td>
                  <td colspan="2" class="exl-box-val">${esc(sr?.value)}</td>
                </tr>
              `;
            })
            .join("")}
          <!-- R20..R22 -->
          <tr><td colspan="3" class="exl-party-line">${esc(billToLines[3])}</td><td colspan="3"></td></tr>
          <tr><td colspan="3" class="exl-party-line">${esc(billToLines[4])}</td><td colspan="3"></td></tr>
          <tr><td colspan="3" class="exl-party-line">${esc(billToLines[5])}</td><td colspan="3"></td></tr>

          <tr class="exl-spacer-sm"><td colspan="6"></td></tr>

          <!-- R24: Navy Item Header -->
          <tr>
            <th class="exl-th exl-align-center">#</th>
            <th class="exl-th exl-align-left">${esc(m.descriptionColumnHeader)}</th>
            <th class="exl-th exl-align-center">${esc(m.codeColumnHeader)}</th>
            <th class="exl-th exl-align-center">Qty</th>
            <th class="exl-th exl-align-right">Rate (${esc(m.currencySymbolLabel)})</th>
            <th class="exl-th exl-align-right">Amount (${esc(m.currencySymbolLabel)})</th>
          </tr>

          <!-- R25..R32+: Ruled 26pt Item Rows -->
          ${itemRowsHtml.join("")}

          <tr class="exl-spacer-sm"><td colspan="6"></td></tr>

          <!-- R34..R38: Amount in words + Totals -->
          <tr>
            <td colspan="3" class="exl-sec-heading">Amount in words</td>
            <td colspan="2" class="exl-tot-sub-lbl">${esc(m.subtotalLabel)}</td>
            <td class="exl-tot-sub-val">${esc(m.taxableFormatted)}</td>
          </tr>
          <tr>
            <td colspan="3" rowspan="3" class="exl-words-text">
              ${esc(m.amountInWords)}
              ${
                m.inrEquivalentLine
                  ? `<div style="font-size:8pt;font-weight:400;color:#5A6B80;margin-top:3pt;">${esc(m.inrEquivalentLine)}</div>`
                  : ""
              }
            </td>
            <td colspan="2" class="exl-tot-lbl">${esc(taxRow1Lbl)}</td>
            <td class="exl-tot-val">${esc(taxRow1Val)}</td>
          </tr>
          <tr>
            <td colspan="2" class="exl-tot-lbl">${esc(taxRow2Lbl)}</td>
            <td class="exl-tot-val">${esc(taxRow2Val)}</td>
          </tr>
          <tr>
            <td colspan="2" class="exl-tot-lbl">Round off</td>
            <td class="exl-tot-val">${esc(m.roundOffFormatted)}</td>
          </tr>
          <tr>
            <td colspan="3"></td>
            <td colspan="2" class="exl-tot-bar-lbl">${esc(m.totalLabel)}</td>
            <td class="exl-tot-bar-val">${esc(m.totalFormatted)}</td>
          </tr>

          ${hsnScheduleHtml}

          <tr class="exl-spacer-lg"><td colspan="6"></td></tr>

          <!-- R42..R47: Bank details + Terms -->
          <tr>
            <td colspan="3" class="exl-sec-heading">Bank details for payment</td>
            <td colspan="3" class="exl-sec-heading">Terms</td>
          </tr>
          <tr>
            <td colspan="3" class="exl-bank-line">Account name:  ${esc(m.bank.bankAccountName)}</td>
            <td colspan="3" class="exl-term-line">${esc(m.termsLines[0])}</td>
          </tr>
          <tr>
            <td colspan="3" class="exl-bank-line">Bank:  ${esc(m.bank.bankName)}</td>
            <td colspan="3" class="exl-term-line">${esc(m.termsLines[1])}</td>
          </tr>
          <tr>
            <td colspan="3" class="exl-bank-line exl-bank-bold">Account no.:  ${esc(m.bank.bankAccountNumber)}</td>
            <td colspan="3" class="exl-term-line">${esc(m.termsLines[2])}</td>
          </tr>
          <tr>
            <td colspan="3" class="exl-bank-line">IFSC:  ${esc(m.bank.bankIfsc)}${m.bank.swiftCode ? `  ·  SWIFT: ${esc(m.bank.swiftCode)}` : ""}</td>
            <td colspan="3" class="exl-term-line">${esc(m.termsLines[3])}</td>
          </tr>
          <tr>
            <td colspan="3" class="exl-bank-line">Branch:  ${esc(m.bank.bankBranch)}</td>
            <td colspan="3" class="exl-term-line">${esc(m.termsLines[4])}</td>
          </tr>
          ${
            m.acceptedMethodsLine || m.paymentQrDataUri
              ? `<tr>
            <td colspan="6" class="exl-bank-line exl-pay-methods" style="white-space:normal;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8pt;">
                <div>
                  <strong>Payment methods accepted:</strong> ${esc(m.acceptedMethodsLine || "")}
                  ${
                    m.paymentQrDataUri
                      ? `<div style="font-size:8pt;color:#5A6B80;margin-top:2pt;">Scan the UPI QR to pay</div>`
                      : ""
                  }
                </div>
                ${
                  m.paymentQrDataUri
                    ? `<img src="${m.paymentQrDataUri}" alt="UPI payment QR" style="width:0.8in;height:0.8in;" />`
                    : ""
                }
              </div>
            </td>
          </tr>`
              : ""
          }

          <tr class="exl-spacer-sm"><td colspan="6"></td></tr>

          <!-- R49..R54: Declaration + Signature -->
          <tr>
            <td colspan="3" class="exl-sec-heading">Declaration</td>
            <td colspan="3" class="exl-for-company">${esc(m.signingForText)}</td>
          </tr>
          <tr>
            <td colspan="3" class="exl-decl-text">${esc(m.declarationText)}</td>
            <td colspan="3" class="exl-sig-space"></td>
          </tr>
          <tr>
            <td colspan="3" class="exl-sig-space"></td>
            <td colspan="3" rowspan="2" class="exl-sig-rule">
              ${
                m.signatureDataUri
                  ? `<img src="${m.signatureDataUri}" alt="Signature" class="exl-sig-img" />`
                  : ""
              }
            </td>
          </tr>
          <tr>
            <td colspan="3" class="exl-sig-space"></td>
          </tr>
          <tr>
            <td colspan="3"></td>
            <td colspan="3" class="exl-sig-name">${esc(m.signatoryPrimaryLine)}</td>
          </tr>
          <tr>
            <td colspan="3"></td>
            <td colspan="3" class="exl-sig-role">${esc(m.signatorySecondaryLine)}</td>
          </tr>

          <tr class="exl-spacer-sm"><td colspan="6"></td></tr>

          <!-- R56..R58: Footer -->
          <tr>
            <td colspan="6" class="exl-footer-1">${esc(m.footerLine1)}</td>
          </tr>
          <tr>
            <td colspan="6" class="exl-footer-2">${esc(m.footerLine2)}</td>
          </tr>
          <tr>
            <td colspan="6" class="exl-footer-2">${esc(m.footerLine3)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}

export function renderStandaloneInvoiceHtml(model: InvoiceRenderModel): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(model.title)} - ${esc(model.detailRows[0]?.value)}</title>
  <style>
    html, body {
      margin: 0;
      padding: 0;
      background: #FFFFFF;
    }
    ${INVOICE_SHEET_CSS}
  </style>
</head>
<body>
  ${renderInvoiceBodyMarkup(model)}
</body>
</html>`;
}
