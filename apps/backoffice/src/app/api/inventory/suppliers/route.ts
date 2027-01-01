import { NextResponse, NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;
  // Names only, for ⌘K: no bank details or price lists.
  if (request.nextUrl.searchParams.get("names")) {
    return NextResponse.json(await prisma.supplier.findMany({ select: { id: true, name: true, status: true }, orderBy: { name: "asc" } }));
  }
  const suppliers = await prisma.supplier.findMany({
    select: {
      id: true,
      name: true,
      supplierCode: true,
      location: true,
      phone: true,
      email: true,
      status: true,
      leadTimeDays: true,
      tags: true,
      bankName: true,
      bankAccountNumber: true,
      bankAccountName: true,
      registrationNumber: true,
      paymentHold: true,
      depositPercent: true,
      depositTermsDays: true,
      deliveryDays: true,
      moq: true,
      paymentTerms: true,
      notes: true,
      supplierProducts: {
        select: {
          id: true,
          productId: true,
          productPackageId: true,
          price: true,
          product: { select: { name: true, sku: true, baseUom: true } },
          productPackage: { select: { packageLabel: true, packageName: true } },
        },
      },
    },
    orderBy: { name: "asc" },
  });

  const mapped = suppliers.map((s) => ({
    id: s.id,
    name: s.name,
    code: s.supplierCode,
    location: s.location ?? "",
    phone: s.phone ?? "",
    email: s.email ?? "",
    status: s.status,
    leadTimeDays: s.leadTimeDays,
    tags: s.tags,
    bankName: s.bankName ?? null,
    bankAccountNumber: s.bankAccountNumber ?? null,
    bankAccountName: s.bankAccountName ?? null,
    registrationNumber: s.registrationNumber ?? null,
    paymentHold: s.paymentHold ?? null,
    depositPercent: s.depositPercent ?? null,
    depositTermsDays: s.depositTermsDays ?? null,
    deliveryDays: s.deliveryDays,
    moq: s.moq ?? "",
    paymentTerms: s.paymentTerms ?? "",
    notes: s.notes ?? "",
    products: s.supplierProducts.map((sp) => ({
      id: sp.id,
      productId: sp.productId,
      productPackageId: sp.productPackageId ?? null,
      name: sp.product.name,
      sku: sp.product.sku,
      price: Number(sp.price),
      uom: sp.productPackage?.packageLabel ?? sp.productPackage?.packageName ?? sp.product.baseUom,
    })),
  }));

  return NextResponse.json(mapped);
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;
  const body = await req.json();
  const {
    name, supplierCode, phone, email, location, leadTimeDays,
    bankName, bankAccountNumber, bankAccountName, registrationNumber, paymentHold,
    depositPercent, depositTermsDays, tags, deliveryDays, moq, paymentTerms, notes,
  } = body;

  const supplier = await prisma.supplier.create({
    data: {
      name,
      supplierCode: supplierCode || null,
      phone: phone || null,
      email: email || null,
      location: location || null,
      leadTimeDays: leadTimeDays ? parseInt(leadTimeDays) : 1,
      bankName: bankName || null,
      bankAccountNumber: bankAccountNumber || null,
      bankAccountName: bankAccountName || null,
      registrationNumber: registrationNumber || null,
      paymentHold: paymentHold || null,
      depositPercent: depositPercent ? parseInt(depositPercent) : null,
      depositTermsDays: depositTermsDays ? parseInt(depositTermsDays) : null,
      tags: Array.isArray(tags) ? tags : [],
      deliveryDays: Array.isArray(deliveryDays) ? deliveryDays : [],
      moq: moq || null,
      paymentTerms: paymentTerms || null,
      notes: notes || null,
    },
  });

  return NextResponse.json(supplier, { status: 201 });
}
