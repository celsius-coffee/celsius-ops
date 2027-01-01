"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFetch } from "@/lib/use-fetch";
import { Chips } from "@/components/numbers/kit";
import { WEEKDAYS, bankShort, deliversText, matchesSupplier, missingDetails, missingText, wePayText } from "@/lib/suppliers";
import { useConfirm, toast } from "@celsius/ui";
import { ArrowLeft, Check, ChevronRight, Loader2, MessageCircle, Pencil, Plus, Search, Trash2, X } from "lucide-react";

type SupplierProduct = { id: string; productId: string; productPackageId: string | null; name: string; sku: string; price: number; uom: string };

type Supplier = {
  id: string;
  name: string;
  code: string;
  location: string;
  phone: string;
  email: string;
  status: string;
  tags: string[];
  leadTimeDays: number;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountName: string | null;
  registrationNumber: string | null;
  paymentHold: string | null;
  depositPercent: number | null;
  depositTermsDays: number | null;
  deliveryDays: string[];
  moq: string;
  paymentTerms: string;
  notes: string;
  products: SupplierProduct[];
};

type SupplierForm = {
  name: string;
  location: string;
  phone: string;
  supplierCode: string;
  leadTimeDays: string;
  tags: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  registrationNumber: string;
  paymentHold: string;
  depositPercent: string;
  depositTermsDays: string;
  email: string;
  deliveryDays: string[];
  moq: string;
  paymentTerms: string;
  notes: string;
};

type ProductPackageOption = { id: string; sku: string; name: string; label: string; conversion: number; isDefault: boolean };
type ProductOption = { id: string; name: string; sku: string; baseUom: string; packages: ProductPackageOption[] };
type SkuOption = { productId: string; packageId: string | null; productName: string; sku: string; packageLabel: string };

const emptyForm: SupplierForm = { name: "", location: "", phone: "", supplierCode: "", leadTimeDays: "1", tags: "", bankName: "", bankAccountNumber: "", bankAccountName: "", registrationNumber: "", paymentHold: "", depositPercent: "", depositTermsDays: "", email: "", deliveryDays: [], moq: "", paymentTerms: "", notes: "" };

export default function SuppliersPage() {
  return <Suspense><Suppliers /></Suspense>;
}

function Suppliers() {
  const asked = useSearchParams().get("open");
  const { data: suppliers = [], isLoading: loading, mutate: reloadSuppliers } = useFetch<Supplier[]>("/api/inventory/suppliers");
  const { data: productOptions = [] } = useFetch<ProductOption[]>("/api/inventory/products");
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SupplierForm>(emptyForm);
  const [priceDialogOpen, setPriceDialogOpen] = useState(false);
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [saving, setSaving] = useState(false);

  // Price list editing
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editPrice, setEditPrice] = useState("");
  const [savingPrice, setSavingPrice] = useState(false);

  const { confirm, ConfirmDialog } = useConfirm();
  const [addingProduct, setAddingProduct] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [selectedSku, setSelectedSku] = useState<SkuOption | null>(null);
  const [newPrice, setNewPrice] = useState("");

  const loadSuppliers = () => reloadSuppliers();

  const [show, setShow] = useState<"all" | "missing">("all");
  const [openId, setOpenId] = useState<string | null>(asked);
  // ⌘K can ask for another supplier while this page is open.
  const [lastAsked, setLastAsked] = useState(asked);
  if (asked !== lastAsked) { setLastAsked(asked); setOpenId(asked); }
  const opened = suppliers.find((s) => s.id === openId) ?? null;
  const incomplete = suppliers.filter((s) => missingDetails(s).length > 0);
  // Searching looks through every supplier, whichever chip is on.
  const filtered = (show === "missing" && !search.trim() ? incomplete : suppliers).filter((s) => matchesSupplier(s, search));

  const closeForm = () => { setDialogOpen(false); setEditingId(null); setForm(emptyForm); };
  const openAdd = () => { window.scrollTo(0, 0); setForm(emptyForm); setEditingId(null); setDialogOpen(true); };

  const openEdit = (supplier: Supplier) => {
    window.scrollTo(0, 0);
    setForm({
      name: supplier.name, location: supplier.location, phone: supplier.phone,
      supplierCode: supplier.code, leadTimeDays: String(supplier.leadTimeDays || 1),
      tags: supplier.tags.join(", "),
      bankName: supplier.bankName ?? "", bankAccountNumber: supplier.bankAccountNumber ?? "", bankAccountName: supplier.bankAccountName ?? "", registrationNumber: supplier.registrationNumber ?? "", paymentHold: supplier.paymentHold ?? "",
      depositPercent: supplier.depositPercent ? String(supplier.depositPercent) : "", depositTermsDays: supplier.depositTermsDays ? String(supplier.depositTermsDays) : "",
      email: supplier.email, deliveryDays: supplier.deliveryDays, moq: supplier.moq, paymentTerms: supplier.paymentTerms, notes: supplier.notes,
    });
    setEditingId(supplier.id);
    setDialogOpen(true);
  };

  const handleSubmit = async () => {
    if (!form.name) return;
    setSaving(true);
    try {
      const url = editingId ? `/api/inventory/suppliers/${editingId}` : "/api/inventory/suppliers";
      const res = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          supplierCode: form.supplierCode || null,
          phone: form.phone || null,
          location: form.location || null,
          leadTimeDays: form.leadTimeDays ? parseInt(form.leadTimeDays) : 1,
          tags: form.tags ? form.tags.split(",").map((t) => t.trim()).filter(Boolean) : [],
          bankName: form.bankName || null,
          bankAccountNumber: form.bankAccountNumber || null,
          bankAccountName: form.bankAccountName || null,
          registrationNumber: form.registrationNumber.trim() || null,
          paymentHold: form.paymentHold.trim() || null,
          depositPercent: form.depositPercent ? parseInt(form.depositPercent) : null,
          depositTermsDays: form.depositTermsDays ? parseInt(form.depositTermsDays) : null,
          email: form.email.trim() || null,
          deliveryDays: form.deliveryDays,
          moq: form.moq.trim() || null,
          paymentTerms: form.paymentTerms.trim() || null,
          notes: form.notes.trim() || null,
        }),
      });
      if (!res.ok) { toast.error("Could not save the supplier. Try again."); return; }
      setDialogOpen(false);
      loadSuppliers();
    } finally {
      setSaving(false);
    }
  };

  const openPriceList = (supplier: Supplier) => {
    window.scrollTo(0, 0);
    setSelectedSupplier(supplier);
    setEditingPriceId(null);
    setAddingProduct(false);
    setPriceDialogOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!(await confirm({ title: "Delete this supplier?", confirmLabel: "Delete", destructive: true }))) return;
    const res = await fetch(`/api/inventory/suppliers/${id}`, { method: "DELETE" });
    if (!res.ok) { toast.error("Could not delete this supplier. They have orders or bills on file."); return; }
    toast.success("Supplier deleted");
    setOpenId(null);
    loadSuppliers();
  };

  // ── Price list editing ──────────────────────────────────────────────────

  const startEditPrice = (product: SupplierProduct) => {
    setEditingPriceId(product.id);
    setEditPrice(product.price.toFixed(2));
  };

  const savePrice = async (product: SupplierProduct) => {
    if (!selectedSupplier) return;
    const price = parseFloat(editPrice);
    if (isNaN(price) || price < 0) return;
    setSavingPrice(true);
    try {
      const res = await fetch(`/api/inventory/suppliers/${selectedSupplier.id}/products`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Send the row's package: without it the API could not find the
        // packaged row and created a phantom package-less duplicate instead.
        body: JSON.stringify({ productId: product.productId, productPackageId: product.productPackageId, price }),
      });
      if (res.ok) {
        // Update local state
        setSelectedSupplier((prev) =>
          prev ? { ...prev, products: prev.products.map((p) => p.id === product.id ? { ...p, price } : p) } : prev
        );
        setEditingPriceId(null);
        loadSuppliers();
      }
    } finally {
      setSavingPrice(false);
    }
  };

  const addProduct = async () => {
    if (!selectedSupplier || !selectedSku || !newPrice) return;
    const price = parseFloat(newPrice);
    if (isNaN(price) || price < 0) return;
    setSavingPrice(true);
    try {
      const res = await fetch(`/api/inventory/suppliers/${selectedSupplier.id}/products`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: selectedSku.productId,
          productPackageId: selectedSku.packageId || undefined,
          price,
        }),
      });
      if (res.ok) {
        const newSp = await res.json();
        setSelectedSupplier((prev) =>
          prev ? { ...prev, products: [...prev.products, newSp] } : prev
        );
        setAddingProduct(false);
        setSelectedSku(null);
        setNewPrice("");
        setProductSearch("");
        loadSuppliers();
      }
    } finally {
      setSavingPrice(false);
    }
  };

  const removeProduct = async (sp: SupplierProduct) => {
    if (!selectedSupplier) return;
    if (!(await confirm({
      title: `Remove ${sp.name} from price list?`,
      confirmLabel: "Remove",
      destructive: true,
    }))) return;
    const res = await fetch(`/api/inventory/suppliers/${selectedSupplier.id}/products`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ supplierProductId: sp.id }),
    });
    if (res.ok) {
      setSelectedSupplier((prev) =>
        prev ? { ...prev, products: prev.products.filter((p) => p.id !== sp.id) } : prev
      );
      loadSuppliers();
    }
  };

  // Flatten products into SKU options (one entry per package)
  const allSkuOptions: SkuOption[] = productOptions.flatMap((p) =>
    p.packages.length > 0
      ? p.packages.map((pkg): SkuOption => ({
          productId: p.id,
          packageId: pkg.id,
          productName: p.name,
          sku: pkg.sku || p.sku,
          packageLabel: pkg.label || pkg.name,
        }))
      : [{ productId: p.id, packageId: null, productName: p.name, sku: p.sku, packageLabel: p.baseUom } as SkuOption]
  );

  // SKUs not yet linked to this supplier
  const availableSkus = allSkuOptions.filter(
    (s) =>
      !selectedSupplier?.products.some(
        (sp) => sp.productId === s.productId && (sp.productPackageId ?? null) === s.packageId
      ) &&
      (!productSearch ||
        s.productName.toLowerCase().includes(productSearch.toLowerCase()) ||
        s.sku.toLowerCase().includes(productSearch.toLowerCase()) ||
        s.packageLabel.toLowerCase().includes(productSearch.toLowerCase()))
  );

  const updateField = (key: Exclude<keyof SupplierForm, "deliveryDays">, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader2 className="h-6 w-6 animate-spin text-brand-text" />
      </div>
    );
  }

  const facts: [string, string][] = opened
    ? [
        ["Phone", opened.phone], ["Email", opened.email], ["Location", opened.location],
        ["Delivers", deliversText(opened)], ["Smallest order", opened.moq], ["We pay", wePayText(opened)],
        ["Bank", bankShort(opened)], ["Account name", opened.bankAccountName ?? ""], ["Registration number", opened.registrationNumber ?? ""], ["Payment on hold", opened.paymentHold ?? ""],
        ["Supplier code", opened.code], ["Tags", opened.tags.join(", ")],
      ]
    : [];

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 pt-4 pb-10 md:px-8 md:pt-6">
      <ConfirmDialog />
      {!dialogOpen && !priceDialogOpen && !opened && (<>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-[26px] font-bold leading-8 text-text max-md:sr-only">Suppliers</h1>
          <p className="text-sm text-text-2">How to reach each supplier, when they deliver and how we pay them.</p>
        </div>
        <Button onClick={openAdd} className="bg-ink text-on-ink hover:bg-ink-hover max-md:h-11"><Plus className="mr-1.5 h-4 w-4" />Add supplier</Button>
      </div>

      <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative md:w-80">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-3" />
          <Input aria-label="Search suppliers" placeholder="Name, phone or what they sell" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 max-md:h-11" />
        </div>
        <Chips label="Show" value={show} onPick={setShow} options={[{ key: "all", label: `All ${suppliers.length}` }, { key: "missing", label: `Details missing ${incomplete.length}` }]} />
      </div>

      <div className="mt-4 overflow-hidden rounded-card border border-line bg-surface">
        <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_20px] gap-4 border-b border-line px-4 py-2 text-[12px] text-text-2 lg:grid">
          <span>Supplier</span><span>Phone</span><span>Delivers</span><span>We pay</span><span>Bank</span><span />
        </div>
        {filtered.length === 0 && (
          <p className="px-4 py-12 text-center text-sm text-text-2">{search.trim() ? `No supplier matches "${search.trim()}".` : show === "missing" ? "Every supplier has their details." : "No suppliers yet."}</p>
        )}
        <ul>
          {filtered.map((s) => {
            const missing = missingDetails(s);
            return (
              <li key={s.id} className="border-b border-line last:border-b-0">
                <button type="button" onClick={() => { window.scrollTo(0, 0); setOpenId(s.id); }}
                  className="grid w-full grid-cols-[minmax(0,1fr)_20px] items-center gap-x-4 gap-y-0.5 px-4 py-3 text-left text-[13px] text-text-2 hover:bg-raised active:bg-sunken lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_20px]">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-text">{s.name}</span>
                    <span className="flex flex-wrap gap-1.5">
                      {s.status !== "ACTIVE" && <span className="text-[12px] text-text-3">Not in use</span>}
                      {missing.length > 0 && <span className="rounded-full bg-warn-soft px-2 text-[11px] font-medium leading-[18px] text-warn-text">{missingText(s)}</span>}
                    </span>
                  </span>
                  <span className="truncate tabular-nums max-lg:order-3 max-lg:col-span-2">{s.phone || <span className="max-lg:hidden">–</span>}</span>
                  <span className="truncate max-lg:hidden">{deliversText(s)}</span>
                  <span className="truncate max-lg:hidden">{wePayText(s) || "Not known yet"}</span>
                  <span className="truncate tabular-nums max-lg:hidden">{bankShort(s) || "–"}</span>
                  <ChevronRight aria-hidden className="h-4 w-4 text-text-3 max-lg:order-2" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      </>)}

      {!dialogOpen && !priceDialogOpen && opened && (
        <div className="max-w-[760px]">
          <button onClick={() => setOpenId(null)} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-text-2 hover:text-text md:min-h-8">
            <ArrowLeft className="h-4 w-4" /> All suppliers
          </button>
          <h1 className="mt-2 font-heading text-[26px] font-bold leading-8 text-text">{opened.name}</h1>
          {missingDetails(opened).length > 0 && <p className="mt-1 text-sm text-warn-text">{missingText(opened)}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => openEdit(opened)} className="bg-ink text-on-ink hover:bg-ink-hover max-md:h-11"><Pencil className="mr-1.5 h-4 w-4" />Edit</Button>
            <Button variant="outline" className="max-md:h-11" onClick={() => openPriceList(opened)}>Price list ({opened.products.length})</Button>
            {opened.phone && (
              <a href={`https://wa.me/${opened.phone.replace(/\D/g, "").replace(/^0/, "60")}`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-ctl border border-line px-3 text-sm font-medium text-text hover:bg-raised max-md:h-11">
                <MessageCircle className="h-4 w-4" /> WhatsApp
              </a>
            )}
            <Button variant="ghost" className="text-danger-text max-md:h-11" onClick={() => handleDelete(opened.id)}><Trash2 className="mr-1.5 h-4 w-4" />Delete</Button>
          </div>
          <dl className="mt-5 overflow-hidden rounded-card border border-line bg-surface">
            {facts.map(([k, v]) => (
              <div key={k} className="grid gap-x-4 border-b border-line px-4 py-2.5 text-sm last:border-b-0 sm:grid-cols-[160px_minmax(0,1fr)]">
                <dt className="text-text-2">{k}</dt>
                <dd className={"min-w-0 break-words " + (v ? "text-text" : "text-text-3")}>{v || "Not known yet"}</dd>
              </div>
            ))}
          </dl>
          {opened.notes && <p className="mt-4 whitespace-pre-line text-sm text-text-2">{opened.notes}</p>}
        </div>
      )}

      {/* Add/Edit: a full page, not a modal */}
      {dialogOpen && (
        <div className="max-w-[760px]">
          <button onClick={closeForm} className="inline-flex items-center gap-1.5 text-sm text-text-2 hover:text-text">
            <ArrowLeft className="h-4 w-4" /> {opened ? opened.name : "All suppliers"}
          </button>
          <h1 className="mt-3 text-2xl font-semibold leading-[30px] tracking-[-0.01em] text-text">{editingId ? `Edit ${form.name || "supplier"}` : "Add supplier"}</h1>
          <p className="mt-0.5 text-sm text-text-2">Who they are, how to reach and pay them, and how long they take to deliver.</p>
          <div className="mt-5 grid gap-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-medium text-text-2">Supplier name</label>
                <Input className="mt-1" placeholder="e.g. Sri Ternak" value={form.name} onChange={(e) => updateField("name", e.target.value)} />
              </div>
              <div>
                <label className="text-sm font-medium text-text-2">Supplier code</label>
                <Input className="mt-1" placeholder="e.g. ST001" value={form.supplierCode} onChange={(e) => updateField("supplierCode", e.target.value)} />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-medium text-text-2">Location</label>
                <Input className="mt-1" placeholder="e.g. Putrajaya" value={form.location} onChange={(e) => updateField("location", e.target.value)} />
              </div>
              <div>
                <label className="text-sm font-medium text-text-2">WhatsApp number</label>
                <Input className="mt-1" placeholder="+60123456789" value={form.phone} onChange={(e) => updateField("phone", e.target.value)} />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-medium text-text-2">Days to deliver</label>
                <Input className="mt-1" type="number" min="1" placeholder="1" value={form.leadTimeDays} onChange={(e) => updateField("leadTimeDays", e.target.value)} />
              </div>
              <div>
                <label className="text-sm font-medium text-text-2">Tags</label>
                <Input className="mt-1" placeholder="Fresh, Daily" value={form.tags} onChange={(e) => updateField("tags", e.target.value)} />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="sup-email" className="text-sm font-medium text-text-2">Email</label>
                <Input id="sup-email" type="email" className="mt-1" placeholder="orders@supplier.com" value={form.email} onChange={(e) => updateField("email", e.target.value)} />
              </div>
              <div>
                <label htmlFor="sup-moq" className="text-sm font-medium text-text-2">Smallest order</label>
                <Input id="sup-moq" className="mt-1" placeholder="e.g. RM300 for free delivery" value={form.moq} onChange={(e) => updateField("moq", e.target.value)} />
              </div>
            </div>
            <div role="group" aria-label="Delivery days">
              <p className="text-sm font-medium text-text-2">Delivery days</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {WEEKDAYS.map((d) => {
                  const on = form.deliveryDays.includes(d);
                  return (
                    <button key={d} type="button" aria-pressed={on} onClick={() => setForm((f) => ({ ...f, deliveryDays: on ? f.deliveryDays.filter((x) => x !== d) : [...f.deliveryDays, d] }))}
                      className={"h-8 rounded-full border px-3 text-[13px] max-md:h-11 " + (on ? "border-text bg-raised font-semibold text-text" : "border-line text-text-2")}>{d.slice(0, 3)}</button>
                  );
                })}
              </div>
            </div>
            <div>
              <label htmlFor="sup-terms" className="text-sm font-medium text-text-2">When we pay</label>
              <Input id="sup-terms" className="mt-1" placeholder="e.g. 30 days after the invoice" value={form.paymentTerms} onChange={(e) => updateField("paymentTerms", e.target.value)} />
            </div>
            <div>
              <label htmlFor="sup-notes" className="text-sm font-medium text-text-2">Notes</label>
              <Input id="sup-notes" className="mt-1" placeholder="Contact person, order cut-off" value={form.notes} onChange={(e) => updateField("notes", e.target.value)} />
            </div>
            <div className="rounded-lg border border-line bg-info-soft p-3">
              <p className="mb-2 text-xs font-medium text-info-text">Bank details</p>
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-medium text-text-2">Bank name</label>
                  <Input className="mt-1" placeholder="e.g. Maybank" value={form.bankName} onChange={(e) => updateField("bankName", e.target.value)} />
                </div>
                <div>
                  <label className="text-xs font-medium text-text-2">Account number</label>
                  <Input className="mt-1" placeholder="e.g. 5123456789" value={form.bankAccountNumber} onChange={(e) => updateField("bankAccountNumber", e.target.value)} />
                </div>
                <div>
                  <label className="text-xs font-medium text-text-2">Account name</label>
                  <Input className="mt-1" placeholder="e.g. Supplier Sdn Bhd" value={form.bankAccountName} onChange={(e) => updateField("bankAccountName", e.target.value)} />
                </div>
                <div>
                  <label htmlFor="sup-reg" className="text-xs font-medium text-text-2">Registration number</label>
                  <Input id="sup-reg" className="mt-1" placeholder="e.g. 202203208254" value={form.registrationNumber} onChange={(e) => updateField("registrationNumber", e.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="sup-hold" className="text-xs font-medium text-text-2">Hold payments, and why</label>
                  <Input id="sup-hold" className="mt-1" placeholder="Leave empty to pay as usual" value={form.paymentHold} onChange={(e) => updateField("paymentHold", e.target.value)} />
                </div>
              </div>
            </div>

            {/* Deposit Payment Terms */}
            <div className="border-t pt-3">
              <p className="text-xs font-semibold text-text-2 mb-2">Deposit terms</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-text-2">Deposit %</label>
                  <Input className="mt-1" type="number" min="0" max="100" placeholder="e.g. 10" value={form.depositPercent} onChange={(e) => updateField("depositPercent", e.target.value)} />
                </div>
                <div>
                  <label className="text-xs font-medium text-text-2">Balance due (days)</label>
                  <Input className="mt-1" type="number" min="0" placeholder="e.g. 21" value={form.depositTermsDays} onChange={(e) => updateField("depositTermsDays", e.target.value)} />
                </div>
              </div>
              <p className="text-[10px] text-text-3 mt-1">Leave empty for normal full payment. Set % for deposit-first suppliers.</p>
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={closeForm}>Cancel</Button>
              <Button onClick={handleSubmit} disabled={saving || !form.name} className="bg-ink text-on-ink hover:bg-ink-hover disabled:opacity-50">
                {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                {editingId ? "Save changes" : "Add supplier"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Price list: a full page, not a modal (product rows with prices) */}
      {priceDialogOpen && (
        <div className="max-w-[960px]">
          <button onClick={() => setPriceDialogOpen(false)} className="inline-flex items-center gap-1.5 text-sm text-text-2 hover:text-text">
            <ArrowLeft className="h-4 w-4" /> {opened ? opened.name : "All suppliers"}
          </button>
          <h1 className="mt-3 text-2xl font-semibold leading-[30px] tracking-[-0.01em] text-text">{selectedSupplier?.name}: price list</h1>
          <p className="mt-0.5 text-sm text-text-2">What this supplier sells us, in which pack, and at what price.</p>
          <div className="mt-5">
          {selectedSupplier && (
            <div className="py-2">
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm text-text-2">{selectedSupplier.products.length} {selectedSupplier.products.length === 1 ? 'product' : 'products'}</p>
                <Button size="sm" variant="outline" onClick={() => { setAddingProduct(true); setProductSearch(""); }}>
                  <Plus className="mr-1 h-3 w-3" />
                  Add product
                </Button>
              </div>

              <div className="rounded-lg border border-line overflow-x-auto">
                <table className="w-full text-sm min-w-[400px]">
                  <thead>
                    <tr className="border-b bg-sunken">
                      <th className="px-3 py-2 text-left font-medium text-text-2">Product</th>
                      <th className="px-3 py-2 text-left font-medium text-text-2">SKU</th>
                      <th className="px-3 py-2 text-left font-medium text-text-2">Package</th>
                      <th className="px-3 py-2 text-right font-medium text-text-2">Price (RM)</th>
                      <th className="px-3 py-2 w-16"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedSupplier.products.length === 0 && !addingProduct && (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-sm text-text-3">
                          No products linked. Tap Add product to add one.
                        </td>
                      </tr>
                    )}
                    {selectedSupplier.products.map((p) => (
                      <tr key={p.id} className="border-b border-line">
                        <td className="px-3 py-2 text-text">{p.name}</td>
                        <td className="px-3 py-2"><code className="rounded bg-sunken px-1 text-xs">{p.sku}</code></td>
                        <td className="px-3 py-2 text-text-2">{p.uom}</td>
                        <td className="px-3 py-2 text-right">
                          {editingPriceId === p.id ? (
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={editPrice}
                              onChange={(e) => setEditPrice(e.target.value)}
                              className="w-20 rounded border border-line-2 px-2 py-0.5 text-right text-sm"
                              autoFocus
                              onKeyDown={(e) => { if (e.key === "Enter") savePrice(p); if (e.key === "Escape") setEditingPriceId(null); }}
                            />
                          ) : (
                            <span className="font-medium text-text">{p.price.toFixed(2)}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {editingPriceId === p.id ? (
                            <div className="flex items-center justify-end gap-1">
                              <button onClick={() => savePrice(p)} disabled={savingPrice} className="text-ok-text hover:text-ok-text">
                                {savingPrice ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                              </button>
                              <button onClick={() => setEditingPriceId(null)} className="text-text-3 hover:text-text-2">
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-end gap-1">
                              <button onClick={() => startEditPrice(p)} className="text-text-3 hover:text-text-2">
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button onClick={() => removeProduct(p)} className="text-text-3 hover:text-danger-text">
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}

                    {/* Add product row */}
                    {addingProduct && (
                      <tr className="border-t border-line bg-sunken/50">
                        <td colSpan={3} className="px-3 py-2">
                          <div className="relative">
                            <input
                              type="text"
                              placeholder="Search product or SKU..."
                              value={productSearch}
                              onChange={(e) => { setProductSearch(e.target.value); setSelectedSku(null); }}
                              className="w-full rounded border border-line-2 px-2 py-1.5 text-sm"
                              autoFocus
                            />
                            {productSearch.length >= 2 && !selectedSku && availableSkus.length > 0 && (
                              <div className="absolute z-10 bottom-full mb-1 max-h-48 w-full overflow-y-auto rounded-md border border-line bg-surface shadow-lg">
                                {availableSkus.slice(0, 10).map((s) => (
                                  <button
                                    key={`${s.productId}-${s.packageId}`}
                                    onClick={() => { setSelectedSku(s); setProductSearch(`${s.productName} — ${s.packageLabel}`); }}
                                    className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-sunken"
                                  >
                                    <span className="font-medium">{s.productName}</span>
                                    <span className="text-text-3 shrink-0">{s.packageLabel} · {s.sku}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="0.00"
                            value={newPrice}
                            onChange={(e) => setNewPrice(e.target.value)}
                            className="w-28 rounded border border-line-2 px-3 py-1.5 text-right text-sm"
                            onKeyDown={(e) => { if (e.key === "Enter") addProduct(); }}
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <button onClick={addProduct} disabled={!selectedSku || !newPrice || savingPrice} className="text-ok-text hover:text-ok-text disabled:text-text-3">
                              {savingPrice ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                            </button>
                            <button onClick={() => { setAddingProduct(false); setProductSearch(""); setSelectedSku(null); setNewPrice(""); }} className="text-text-3 hover:text-text-2">
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          </div>
        </div>
      )}
    </div>
  );
}
