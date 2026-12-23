"use client";

import type { ReactNode } from "react";
import {
  Banknote,
  Bitcoin,
  CreditCard,
  Globe,
  Landmark,
  SquarePen,
  Smartphone,
  Wallet
} from "lucide-react";
import {
  PAYMENT_METHOD_LABELS,
  type PaymentMethodKey,
  type PaymentMethodsConfig
} from "@/lib/payment-methods";
import { Input } from "@/components/ui/primitives";

const ICONS: Record<PaymentMethodKey, ReactNode> = {
  CARDS: <CreditCard className="h-5 w-5 text-sky-500" />,
  UPI: <Smartphone className="h-5 w-5 text-orange-500" />,
  BANK_TRANSFER: <Landmark className="h-5 w-5 text-[#0A2540]" />,
  CRYPTO: <Bitcoin className="h-5 w-5 text-amber-500" />,
  CASH: <Banknote className="h-5 w-5 text-green-600" />,
  PAYPAL: <Wallet className="h-5 w-5 text-blue-700" />,
  WISE: <Globe className="h-5 w-5 text-lime-600" />,
  OTHER: <SquarePen className="h-5 w-5 text-[#0A2540]" />
};

const LEFT_COLUMN: PaymentMethodKey[] = ["CARDS", "UPI", "BANK_TRANSFER", "CRYPTO"];
const RIGHT_COLUMN: PaymentMethodKey[] = ["CASH", "PAYPAL", "WISE", "OTHER"];

export function ToggleSwitch({
  checked,
  onChange,
  label,
  id
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-4 w-10 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14B39A] ${
        checked ? "bg-[#14B39A]/60" : "bg-gray-300"
      }`}
    >
      <span
        className={`absolute h-5 w-5 rounded-full shadow transition-all ${
          checked ? "left-[calc(100%-1.25rem)] bg-[#14B39A]" : "left-0 bg-white border border-gray-200"
        }`}
      />
    </button>
  );
}

export function PaymentMethodsPanel({
  value,
  onChange,
  upiId,
  title = "Payment Methods"
}: {
  value: PaymentMethodsConfig;
  onChange: (next: PaymentMethodsConfig) => void;
  /** Company UPI VPA; required for the QR code to be generated. */
  upiId?: string | null;
  title?: string;
}) {
  function toggleMethod(key: PaymentMethodKey, on: boolean) {
    const set = new Set(value.methods);
    if (on) set.add(key);
    else set.delete(key);
    // The QR code is a UPI payment QR, so it cannot stay on without UPI.
    const qrCode = key === "UPI" && !on ? false : value.qrCode;
    onChange({ ...value, qrCode, methods: Array.from(set) });
  }

  function renderRow(key: PaymentMethodKey) {
    const on = value.methods.includes(key);
    return (
      <div key={key} className="flex items-center gap-3 py-3">
        <ToggleSwitch
          checked={on}
          onChange={(next) => toggleMethod(key, next)}
          label={PAYMENT_METHOD_LABELS[key]}
        />
        {ICONS[key]}
        <span className="text-sm font-medium text-[#0A2540]">
          {PAYMENT_METHOD_LABELS[key]}
        </span>
      </div>
    );
  }

  const otherOn = value.methods.includes("OTHER");

  return (
    <div className="rounded-lg border border-[#C9D3DF] bg-white">
      <div className="flex items-center justify-between border-b border-[#C9D3DF] px-4 py-3 mx-1">
        <h3 className="text-sm font-bold text-[#0A2540]">{title}</h3>
        <div className="flex items-center gap-3">
          <span
            className={`text-sm font-semibold ${value.qrCode ? "text-[#0A2540]" : "text-[#5A6B80]"}`}
          >
            QR Code
          </span>
          <ToggleSwitch
            checked={value.qrCode}
            onChange={(next) => {
              const methods =
                next && !value.methods.includes("UPI")
                  ? [...value.methods, "UPI" as PaymentMethodKey]
                  : value.methods;
              onChange({ ...value, qrCode: next, methods });
            }}
            label="QR Code"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 px-4 py-2">
        <div>{LEFT_COLUMN.map(renderRow)}</div>
        <div>{RIGHT_COLUMN.map(renderRow)}</div>
      </div>

      {otherOn && (
        <div className="px-4 pb-3">
          <Input
            placeholder="Describe other method (e.g. Cheque in favour of ...)"
            maxLength={120}
            value={value.otherNote || ""}
            onChange={(e) => onChange({ ...value, otherNote: e.target.value })}
          />
        </div>
      )}

      {value.qrCode && !upiId && (
        <p className="mx-4 mb-3 rounded border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800">
          Add your UPI ID in Settings → Bank Details so the payment QR can be generated.
        </p>
      )}
    </div>
  );
}
