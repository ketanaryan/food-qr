"use client";

import React, { useEffect, useState } from "react";
import { Printer, X, Check, Wifi, Monitor, ChefHat, Receipt, Zap } from "lucide-react";
import toast from "react-hot-toast";
import {
  PrinterSettings,
  DEFAULT_PRINTER_SETTINGS,
  loadPrinterSettings,
  savePrinterSettings,
  sendTestPrint,
} from "@/lib/printerService";

export function PrinterSettingsPanel({ onSaved }: { onSaved?: (settings: PrinterSettings) => void }) {
  const [settings, setSettings] = useState<PrinterSettings>(DEFAULT_PRINTER_SETTINGS);
  const [testingTarget, setTestingTarget] = useState<"KITCHEN" | "BILLING" | null>(null);

  useEffect(() => {
    setSettings(loadPrinterSettings());
  }, []);

  const handleSave = () => {
    const saved = savePrinterSettings(settings);
    setSettings(saved);
    toast.success("Printer settings saved!", { icon: "🖨️" });
    if (onSaved) onSaved(saved);
  };

  const handleTest = async (target: "KITCHEN" | "BILLING") => {
    setTestingTarget(target);
    try {
      await sendTestPrint(target, settings);
    } finally {
      setTestingTarget(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Silent Print Bridge Mode Toggle */}
      <section className="bg-white rounded-2xl border border-[#e8e1d6] p-4 sm:p-5 space-y-4 shadow-2xs">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Zap size={16} className="text-amber-600 shrink-0" />
              <h3 className="font-bold text-gray-900 text-sm sm:text-base">
                Silent Print Bridge Mode
              </h3>
            </div>
            <p className="text-xs sm:text-sm text-gray-500">
              {settings.silentBridgeEnabled
                ? "ON: Sends Kitchen & Billing KOTs silently to the mapped printers without browser popup."
                : "OFF: Falls back to standard browser window.print() 80mm slip preview."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const next = { ...settings, silentBridgeEnabled: !settings.silentBridgeEnabled };
              setSettings(next);
              savePrinterSettings(next);
            }}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              settings.silentBridgeEnabled ? "bg-emerald-600" : "bg-gray-300"
            }`}
            role="switch"
            aria-checked={settings.silentBridgeEnabled}
          >
            <span
              className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                settings.silentBridgeEnabled ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        <div className={settings.silentBridgeEnabled ? "" : "opacity-60"}>
          <label className="block text-xs font-bold text-gray-700 mb-1.5">
            Local Print Bridge URL (or auto-uses QZ Tray if installed)
          </label>
          <div className="flex items-center gap-2">
            <Wifi size={15} className="text-gray-400 shrink-0" />
            <input
              type="text"
              value={settings.bridgeUrl}
              onChange={(e) => setSettings({ ...settings, bridgeUrl: e.target.value })}
              placeholder="http://localhost:9100/print"
              className="w-full border border-gray-300 rounded-xl px-3 py-2 text-xs sm:text-sm font-mono text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
          </div>
          <p className="text-[11px] text-gray-400 mt-1">
            Supports QZ Tray websocket or any local HTTP thermal print relay (default: http://localhost:9100/print).
          </p>
        </div>
      </section>

      {/* Station 1: Kitchen Printer */}
      <section className="bg-white rounded-2xl border border-[#e8e1d6] p-4 sm:p-5 space-y-3 shadow-2xs">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <ChefHat size={17} />
          </div>
          <div>
            <h3 className="font-bold text-gray-900 text-sm sm:text-base">
              Kitchen Printer Target
            </h3>
            <p className="text-xs text-gray-500">
              Prints Kitchen KOT ONLY (Order #, Table, Time, Items, Qty, Chef Notes — NO prices).
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={settings.kitchenPrinter}
            onChange={(e) => setSettings({ ...settings, kitchenPrinter: e.target.value })}
            placeholder="Kitchen_Printer or 192.168.1.50:9100"
            className="flex-1 border border-gray-300 rounded-xl px-3 py-2.5 text-sm font-mono text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
          <button
            type="button"
            onClick={() => handleTest("KITCHEN")}
            disabled={testingTarget !== null}
            className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-95 disabled:opacity-50 shrink-0"
          >
            <Printer size={14} />
            <span>{testingTarget === "KITCHEN" ? "Testing..." : "Test Print"}</span>
          </button>
        </div>
      </section>

      {/* Station 2: Billing Counter Printer */}
      <section className="bg-white rounded-2xl border border-[#e8e1d6] p-4 sm:p-5 space-y-3 shadow-2xs">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
            <Receipt size={17} />
          </div>
          <div>
            <h3 className="font-bold text-gray-900 text-sm sm:text-base">
              Billing Counter Printer Target
            </h3>
            <p className="text-xs text-gray-500">
              Prints Counter KOT Copy (Order #, Table, Time, Items, Qty, Unit Prices & Subtotal).
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={settings.billingPrinter}
            onChange={(e) => setSettings({ ...settings, billingPrinter: e.target.value })}
            placeholder="Billing_Printer or 192.168.1.51:9100"
            className="flex-1 border border-gray-300 rounded-xl px-3 py-2.5 text-sm font-mono text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <button
            type="button"
            onClick={() => handleTest("BILLING")}
            disabled={testingTarget !== null}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-95 disabled:opacity-50 shrink-0"
          >
            <Monitor size={14} />
            <span>{testingTarget === "BILLING" ? "Testing..." : "Test Print"}</span>
          </button>
        </div>
      </section>

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={handleSave}
          className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#1E1B16] hover:bg-black text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition active:scale-95 shadow-sm"
        >
          <Check size={16} />
          <span>Save Printer Settings</span>
        </button>
      </div>
    </div>
  );
}

export default function PrinterSettingsModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-[#F8F5F0] w-full max-w-xl rounded-3xl shadow-2xl border border-[#e8e1d6] overflow-hidden my-auto">
        <div className="bg-[#1E1B16] text-white px-5 py-4 flex items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Printer size={18} className="text-amber-400" />
            <div>
              <h2 className="font-bold text-base">Printer Settings (Dual KOT Routing)</h2>
              <p className="text-[11px] text-amber-200/70">
                Configure separate Kitchen & Billing Counter thermal printers
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 sm:p-5 max-h-[80vh] overflow-y-auto">
          <PrinterSettingsPanel onSaved={onClose} />
        </div>
      </div>
    </div>
  );
}
