import { NextRequest, NextResponse } from "next/server";
import { buildInvoiceRenderModel } from "@/lib/pdf/invoice-template-model";
import { renderInvoicePdfBuffer } from "@/lib/pdf/pdf-renderer";
import { ALL_ROLES, jsonErrorResponse, runTenantAction } from "@/lib/rbac";
import { getPrivateObjectBuffer, putPrivateObject } from "@/lib/storage";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const doc = await runTenantAction(ALL_ROLES, (ctx, tx) =>
      tx.salesDocument.findFirst({
        where: { id, companyId: ctx.companyId },
        include: {
          company: true,
          customer: true,
          lines: { orderBy: { lineNumber: "asc" } }
        }
      })
    );

    if (!doc) {
      return NextResponse.json({ error: "Document not found" }, { status: 404 });
    }

    let bytes: Buffer | null = null;
    if (doc.pdfStorageKey) {
      try {
        bytes = await getPrivateObjectBuffer(doc.pdfStorageKey);
      } catch {
        bytes = null;
      }
    }

    if (!bytes) {
      let logoDataUri: string | null = null;
      if (doc.company.logoStorageKey) {
        try {
          const buf = await getPrivateObjectBuffer(doc.company.logoStorageKey);
          logoDataUri = `data:image/png;base64,${buf.toString("base64")}`;
        } catch {
          logoDataUri = null;
        }
      }

      const renderModel = buildInvoiceRenderModel({
        customTitle: doc.docType === "QUOTATION" ? "QUOTATION" : "PROFORMA INVOICE",
        copyLabel: "ORIGINAL FOR RECIPIENT",
        invoiceNumber: doc.documentNumber,
        status: "ISSUED",
        invoiceDate: doc.issueDate,
        dueDays: 15,
        referenceLabel: "PO / Ref.",
        poNumber: doc.poNumber,
        poDate: null,
        projectName: doc.projectName,
        reverseCharge: false,
        placeOfSupplyState: doc.placeOfSupplyState,
        placeOfSupplyCode: doc.placeOfSupplyCode,
        gstRateBps: doc.gstRateBps,
        currencyCode: doc.currencyCode,
        tdsNote: doc.company.defaultTdsNote,
        otherNotes: doc.notes,
        issuer: {
          legalName: doc.company.legalName,
          addressLine1: doc.company.addressLine1,
          addressLine2: doc.company.addressLine2,
          stateName: doc.company.stateName,
          stateCode: doc.company.stateCode,
          isGstRegistered: doc.company.isGstRegistered,
          gstin: doc.company.gstin,
          pan: doc.company.pan,
          cin: doc.company.cin,
          udyamNumber: doc.company.udyamNumber,
          email: doc.company.email,
          website: doc.company.website,
          phone: doc.company.phone,
          signingForText: doc.company.signingForText,
          signatoryName: doc.company.signatoryName,
          signatoryDesignation: doc.company.signatoryDesignation,
          logoStorageKey: doc.company.logoStorageKey,
          signatureStorageKey: doc.company.signatureStorageKey
        },
        bank: {
          bankAccountName: doc.company.bankAccountName,
          bankName: doc.company.bankName,
          bankAccountNumber: doc.company.bankAccountNumber,
          bankIfsc: doc.company.bankIfsc,
          bankBranch: doc.company.bankBranch
        },
        customer: {
          legalName: doc.customer.legalName,
          addressLine1: doc.customer.addressLine1,
          addressLine2: doc.customer.addressLine2,
          addressLine3: doc.customer.addressLine3,
          stateName: doc.customer.stateName,
          stateCode: doc.customer.stateCode,
          gstin: doc.customer.gstin,
          pan: doc.customer.pan,
          contactPerson: doc.customer.contactPerson,
          contactEmailOrPhone: doc.customer.contactEmailOrPhone
        },
        logoDataUri,
        lines: doc.lines.map((l) => ({
          itemType: l.itemType,
          description: l.description,
          sacOrHsnCode: l.sacOrHsnCode,
          quantity: l.quantity.toString(),
          unitRatePaise: l.unitRatePaise,
          discountPaise: l.discountPaise,
          taxRateBps: l.taxRateBps
        }))
      });

      bytes = await renderInvoicePdfBuffer(renderModel);
      await putPrivateObject({
        key: `companies/${doc.companyId}/sales-docs/${doc.id}.pdf`,
        body: bytes,
        contentType: "application/pdf"
      }).catch(() => undefined);
    }

    const name = (doc.documentNumber || doc.docType).replace(/\//g, "-");
    const inline = req.nextUrl.searchParams.get("inline") === "1";
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name}.pdf"`,
        "Cache-Control": "private, no-store"
      }
    });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}
