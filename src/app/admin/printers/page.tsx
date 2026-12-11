"use client";

import React from "react";
import { Printer } from "lucide-react";
import { PrinterSettingsPanel } from "@/components/common/PrinterSettingsModal";

export default function PrinterSettingsPage() {
  return (
    <div className="min-h-screen bg-gray-50 p-3 sm:p-6 lg:p-10 w-full max-w-full overflow-x-hidden">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#1E1B16] text-amber-400 flex items-center justify-center shrink-0">
            <Printer size={20} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Printer Settings</h1>
            <p className="text-sm text-gray-500">
              Map separate 80mm thermal printers for Kitchen KOT and Billing Counter copies.
            </p>
          </div>
        </div>

        <PrinterSettingsPanel />
      </div>
    </div>
  );
}
