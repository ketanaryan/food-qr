import toast from "react-hot-toast";
import React from "react";

export interface PrinterSettings {
  kitchenPrinter: string;
  billingPrinter: string;
  silentBridgeEnabled: boolean;
}

export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  kitchenPrinter: "Kitchen_Printer",
  billingPrinter: "Billing_Printer",
  silentBridgeEnabled: false,
};

const STORAGE_KEY = "wb_printer_settings";
let qzSecurityConfigured = false;

export function loadPrinterSettings(): PrinterSettings {
  if (typeof window === "undefined") return { ...DEFAULT_PRINTER_SETTINGS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRINTER_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      kitchenPrinter:
        String(parsed.kitchenPrinter || DEFAULT_PRINTER_SETTINGS.kitchenPrinter).trim() ||
        DEFAULT_PRINTER_SETTINGS.kitchenPrinter,
      billingPrinter:
        String(parsed.billingPrinter || DEFAULT_PRINTER_SETTINGS.billingPrinter).trim() ||
        DEFAULT_PRINTER_SETTINGS.billingPrinter,
      silentBridgeEnabled: Boolean(parsed.silentBridgeEnabled),
    };
  } catch {
    return { ...DEFAULT_PRINTER_SETTINGS };
  }
}

export function savePrinterSettings(settings: PrinterSettings): PrinterSettings {
  const clean: PrinterSettings = {
    kitchenPrinter: settings.kitchenPrinter.trim() || DEFAULT_PRINTER_SETTINGS.kitchenPrinter,
    billingPrinter: settings.billingPrinter.trim() || DEFAULT_PRINTER_SETTINGS.billingPrinter,
    silentBridgeEnabled: Boolean(settings.silentBridgeEnabled),
  };
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    } catch {}
  }
  return clean;
}

/**
 * Safely loads qz-tray on the client side only (avoids Next.js SSR `window is not defined` errors)
 * and configures the production certificate and server-side SHA-512 signature promises.
 */
export async function getQzTray(): Promise<any> {
  if (typeof window === "undefined") {
    throw new Error("QZ Tray is only available in browser environments");
  }
  const mod = await import("qz-tray");
  const qz = mod.default || mod;

  if (!qzSecurityConfigured) {
    qz.security.setCertificatePromise(
      (resolve: (certificate?: string) => void, reject: (error: Error) => void) => {
        fetch("/digital-certificate.txt")
          .then((response) => {
            if (!response.ok) {
              throw new Error(`Certificate request failed (${response.status})`);
            }
            return response.text();
          })
          .then(resolve)
          .catch(reject);
      },
    );
    qz.security.setSignatureAlgorithm("SHA512");
    qz.security.setSignaturePromise(
      (toSign: string) => (resolve: (signature?: string) => void, reject: (error: Error) => void) => {
        fetch("/api/qz-sign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ toSign }),
        })
          .then(async (response) => {
            const body = await response.json();
            if (!response.ok) {
              throw new Error(body.error || `Signing request failed (${response.status})`);
            }
            if (typeof body.signature !== "string") {
              throw new Error("Signing response did not contain a signature");
            }
            resolve(body.signature);
          })
          .catch(reject);
      },
    );
    qzSecurityConfigured = true;
  }

  return qz;
}

export async function getQzConnectionStatus(): Promise<"Connected" | "Disconnected"> {
  if (typeof window === "undefined") return "Disconnected";
  try {
    const qz = await getQzTray();
    return qz.websocket.isActive() ? "Connected" : "Disconnected";
  } catch {
    return "Disconnected";
  }
}

export async function connectQzTray(): Promise<boolean> {
  const qz = await getQzTray();
  if (!qz.websocket.isActive()) {
    await qz.websocket.connect(); // Connects to dedicated WSS port 8181
  }
  return qz.websocket.isActive();
}

export async function detectQzPrinters(): Promise<string[]> {
  const qz = await getQzTray();
  if (!qz.websocket.isActive()) {
    await qz.websocket.connect(); // Connects to dedicated WSS port 8181
  }
  const printers = await qz.printers.find();
  return Array.isArray(printers) ? printers : printers ? [String(printers)] : [];
}

export async function printViaQZTray(printerName: string, printData: string): Promise<void> {
  const qz = await getQzTray();
  if (!qz.websocket.isActive()) {
    await qz.websocket.connect(); // Connects to dedicated WSS port 8181
  }
  const foundPrinter = await qz.printers.find(printerName);
  const config = qz.configs.create(foundPrinter);
  await qz.print(config, [printData]);
}

export interface KotLineItem {
  name: string;
  qty: number;
  price: number;
}

export interface KotPayload {
  orderNumber: string | number;
  tableNumber: string;
  items: KotLineItem[];
  notes?: string;
  captain?: string;
  timestamp?: string;
  returnPath?: string;
}

function escapeHtml(str: any): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatTableLabel(tableNumber: string): string {
  const clean = String(tableNumber || "").trim();
  if (/^(Swiggy|Zomato|Takeaway)/i.test(clean)) {
    return clean.toUpperCase();
  }
  return `TABLE ${clean}`;
}

function formatTimestamp(ts?: string): string {
  const d = ts ? new Date(ts) : new Date();
  if (isNaN(d.getTime())) {
    return new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
  }
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
}

export function computeKotSubtotal(items: KotLineItem[]): number {
  return items.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.qty) || 0), 0);
}

/**
 * Job 1 (target: "KITCHEN") - Browser HTML 80mm fallback:
 * Clean 80mm thermal Kitchen KOT containing ONLY Order/KOT number,
 * Table number / Order type, Timestamp, Item names, Quantities, and Chef notes/modifiers.
 * NO prices or tax are shown on the Kitchen KOT.
 */
export function buildKitchenKotHtml(payload: KotPayload): string {
  const tableLabel = formatTableLabel(payload.tableNumber);
  const timeStr = formatTimestamp(payload.timestamp);
  const returnPath = payload.returnPath || "/pos";

  const rows = payload.items
    .map(
      (item) => `
      <div style="display:flex; justify-content:space-between; align-items:flex-start; font-size:15px; font-weight:800; padding:6px 0; border-bottom:1px dashed #999;">
        <span style="flex:1; padding-right:8px;">${escapeHtml(item.name)}</span>
        <span style="font-size:16px; white-space:nowrap;">x${escapeHtml(item.qty)}</span>
      </div>`
    )
    .join("");

  return `<!DOCTYPE html>
<html>
  <head>
    <title>KITCHEN KOT #${escapeHtml(payload.orderNumber)} - ${escapeHtml(tableLabel)}</title>
    <style>
      @page { margin: 0; size: 80mm auto; }
      @media print { .no-print { display: none !important; } }
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; width: 72mm; margin: 0 auto; padding: 10px; font-size: 13px; color: #000; }
      .center { text-align: center; }
      .bold { font-weight: bold; }
      .divider { border-bottom: 2px dashed #000; margin: 8px 0; }
    </style>
  </head>
  <body>
    <div class="no-print" style="position: sticky; top: 0; background: #1E1B16; padding: 10px 8px; margin: -10px -10px 10px -10px; display: flex; gap: 8px; justify-content: space-between; align-items: center; z-index: 9999; border-bottom: 2px solid #555;">
      <button onclick="handleBackOrClose()" style="background: #ef4444; color: white; border: none; padding: 8px 12px; border-radius: 6px; font-weight: bold; font-size: 12px; cursor: pointer;">
        &larr; Back
      </button>
      <span style="color:#fbbf24; font-weight:bold; font-size:11px;">KITCHEN COPY</span>
      <button onclick="window.print()" style="background: #ea580c; color: white; border: none; padding: 8px 14px; border-radius: 6px; font-weight: bold; font-size: 12px; cursor: pointer;">
        Print Kitchen KOT
      </button>
    </div>
    <div class="center bold" style="font-size:18px; letter-spacing: 1px;">*** KITCHEN KOT ***</div>
    <div class="center bold" style="font-size:13px; margin-top:2px;">HOTEL WHITE BLISS</div>
    <div class="divider"></div>
    <div style="display:flex; justify-content:space-between; font-weight:900; font-size:16px;">
      <span>${escapeHtml(tableLabel)}</span>
      <span>KOT #${escapeHtml(payload.orderNumber)}</span>
    </div>
    <div style="display:flex; justify-content:space-between; font-size:11px; margin-top:4px; color:#333;">
      <span>Time: ${escapeHtml(timeStr)}</span>
      <span>${payload.captain ? `Captain: ${escapeHtml(payload.captain)}` : "Station: KITCHEN"}</span>
    </div>
    <div class="divider"></div>
    <div style="margin: 6px 0;">${rows}</div>
    ${
      payload.notes
        ? `
    <div class="divider"></div>
    <div style="font-weight:bold; font-size:12px; padding: 6px; background: #eee; border-left: 3px solid #000;">
      CHEF NOTE: <span style="font-weight:900;">${escapeHtml(payload.notes.toUpperCase())}</span>
    </div>`
        : ""
    }
    <div class="divider"></div>
    <div class="center" style="font-size:11px; font-weight:bold;">Kitchen Dispatch • No Prices</div>
    <script>
      function handleBackOrClose() {
        try { if (window.opener && !window.opener.closed) { window.close(); return; } } catch(e) {}
        try { window.close(); } catch(e) {}
        setTimeout(function() {
          if (window.history.length > 1) { window.history.back(); }
          else { window.location.href = '${escapeHtml(returnPath)}'; }
        }, 100);
      }
      window.onload = function() {
        window.focus();
        setTimeout(function() { try { window.print(); } catch(e) {} }, 250);
      };
      window.onafterprint = function() {
        if (window.opener) {
          setTimeout(function() { try { window.close(); } catch(e) {} }, 400);
        }
      };
    </script>
  </body>
</html>`;
}

/**
 * Job 2 (target: "BILLING") - Browser HTML 80mm fallback:
 * Clean 80mm thermal Billing/Counter KOT copy containing Order/KOT number,
 * Table number, Timestamp, Items, Quantities, Unit prices, and Subtotal.
 */
export function buildBillingKotHtml(payload: KotPayload): string {
  const tableLabel = formatTableLabel(payload.tableNumber);
  const timeStr = formatTimestamp(payload.timestamp);
  const subtotal = computeKotSubtotal(payload.items);
  const returnPath = payload.returnPath || "/pos";

  const rows = payload.items
    .map((item) => {
      const unitPrice = Number(item.price) || 0;
      const qty = Number(item.qty) || 0;
      const lineTotal = unitPrice * qty;
      return `
      <div style="display:flex; justify-content:space-between; align-items:flex-start; font-size:12px; padding:5px 0; border-bottom:1px dashed #ccc;">
        <div style="flex:1; padding-right:6px;">
          <div style="font-weight:700;">${escapeHtml(qty)} x ${escapeHtml(item.name)}</div>
          <div style="font-size:10px; color:#555;">@ ₹${unitPrice.toFixed(0)}</div>
        </div>
        <span style="font-weight:800; white-space:nowrap;">₹${lineTotal.toFixed(0)}</span>
      </div>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html>
  <head>
    <title>BILLING KOT #${escapeHtml(payload.orderNumber)} - ${escapeHtml(tableLabel)}</title>
    <style>
      @page { margin: 0; size: 80mm auto; }
      @media print { .no-print { display: none !important; } }
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; width: 72mm; margin: 0 auto; padding: 10px; font-size: 12px; color: #000; }
      .center { text-align: center; }
      .bold { font-weight: bold; }
      .divider { border-bottom: 2px dashed #000; margin: 8px 0; }
    </style>
  </head>
  <body>
    <div class="no-print" style="position: sticky; top: 0; background: #1E1B16; padding: 10px 8px; margin: -10px -10px 10px -10px; display: flex; gap: 8px; justify-content: space-between; align-items: center; z-index: 9999; border-bottom: 2px solid #555;">
      <button onclick="handleBackOrClose()" style="background: #ef4444; color: white; border: none; padding: 8px 12px; border-radius: 6px; font-weight: bold; font-size: 12px; cursor: pointer;">
        &larr; Back
      </button>
      <span style="color:#34d399; font-weight:bold; font-size:11px;">BILLING COPY</span>
      <button onclick="window.print()" style="background: #059669; color: white; border: none; padding: 8px 14px; border-radius: 6px; font-weight: bold; font-size: 12px; cursor: pointer;">
        Print Billing KOT
      </button>
    </div>
    <div class="center bold" style="font-size:17px; letter-spacing: 0.5px;">*** COUNTER KOT COPY ***</div>
    <div class="center bold" style="font-size:13px; margin-top:2px;">HOTEL WHITE BLISS</div>
    <div class="divider"></div>
    <div style="display:flex; justify-content:space-between; font-weight:900; font-size:15px;">
      <span>${escapeHtml(tableLabel)}</span>
      <span>KOT #${escapeHtml(payload.orderNumber)}</span>
    </div>
    <div style="display:flex; justify-content:space-between; font-size:11px; margin-top:4px; color:#333;">
      <span>Time: ${escapeHtml(timeStr)}</span>
      <span>${payload.captain ? `Captain: ${escapeHtml(payload.captain)}` : "Station: BILLING"}</span>
    </div>
    <div class="divider"></div>
    <div style="display:flex; justify-content:space-between; font-size:10px; font-weight:bold; text-transform:uppercase; color:#444; padding-bottom:3px; border-bottom:1px solid #000;">
      <span>Item / Rate</span>
      <span>Amount</span>
    </div>
    <div style="margin: 4px 0;">${rows}</div>
    <div class="divider"></div>
    <div style="display:flex; justify-content:space-between; font-weight:900; font-size:15px; padding:4px 0;">
      <span>SUBTOTAL</span>
      <span>₹${subtotal.toFixed(0)}</span>
    </div>
    ${
      payload.notes
        ? `
    <div style="font-size:11px; margin-top:4px; padding:4px; background:#f3f3f3; border-left:2px solid #000;">
      Note: ${escapeHtml(payload.notes)}
    </div>`
        : ""
    }
    <div class="divider"></div>
    <div class="center" style="font-size:10px;">Billing Counter Copy • Provisional KOT</div>
    <script>
      function handleBackOrClose() {
        try { if (window.opener && !window.opener.closed) { window.close(); return; } } catch(e) {}
        try { window.close(); } catch(e) {}
        setTimeout(function() {
          if (window.history.length > 1) { window.history.back(); }
          else { window.location.href = '${escapeHtml(returnPath)}'; }
        }, 100);
      }
      window.onload = function() {
        window.focus();
        setTimeout(function() { try { window.print(); } catch(e) {} }, 250);
      };
      window.onafterprint = function() {
        if (window.opener) {
          setTimeout(function() { try { window.close(); } catch(e) {} }, 400);
        }
      };
    </script>
  </body>
</html>`;
}

/**
 * 80mm ESC/POS raw text payload for Kitchen Printer (NO prices, includes paper cut \x1D\x56\x00)
 */
export function buildKitchenEscPosText(payload: KotPayload): string {
  const tableLabel = formatTableLabel(payload.tableNumber);
  const timeStr = formatTimestamp(payload.timestamp);
  const lines = [
    "\x1B\x40", // ESC @ initialize printer
    "       *** KITCHEN KOT ***",
    "       HOTEL WHITE BLISS",
    "------------------------------------------",
    `${tableLabel.padEnd(22)} KOT #${payload.orderNumber}`,
    `Time: ${timeStr}`,
    payload.captain ? `Captain: ${payload.captain}` : "",
    "------------------------------------------",
    ...payload.items.map((i) => `${i.qty}x ${i.name}`),
    ...(payload.notes
      ? ["------------------------------------------", `CHEF NOTE: ${payload.notes.toUpperCase()}`]
      : []),
    "------------------------------------------",
    "       Kitchen Dispatch - No Prices",
    "\n\n\n\n",
    "\x1D\x56\x00", // GS V 0 full paper cut
  ].filter((l) => l !== "");
  return lines.join("\n");
}

/**
 * 80mm ESC/POS raw text payload for Billing Counter Printer (includes unit prices & subtotal + paper cut \x1D\x56\x00)
 */
export function buildBillingEscPosText(payload: KotPayload): string {
  const tableLabel = formatTableLabel(payload.tableNumber);
  const timeStr = formatTimestamp(payload.timestamp);
  const subtotal = computeKotSubtotal(payload.items);
  const lines = [
    "\x1B\x40", // ESC @ initialize printer
    "     *** COUNTER KOT COPY ***",
    "        HOTEL WHITE BLISS",
    "------------------------------------------",
    `${tableLabel.padEnd(22)} KOT #${payload.orderNumber}`,
    `Time: ${timeStr}`,
    payload.captain ? `Captain: ${payload.captain}` : "",
    "------------------------------------------",
    ...payload.items.map((i) => {
      const unitPrice = Number(i.price) || 0;
      const qty = Number(i.qty) || 0;
      const total = unitPrice * qty;
      return `${qty}x ${i.name} @ Rs.${unitPrice} = Rs.${total}`;
    }),
    "------------------------------------------",
    `SUBTOTAL:                         Rs.${subtotal}`,
    ...(payload.notes ? [`Note: ${payload.notes}`] : []),
    "------------------------------------------",
    "     Billing Counter Provisional Copy",
    "\n\n\n\n",
    "\x1D\x56\x00", // GS V 0 full paper cut
  ].filter((l) => l !== "");
  return lines.join("\n");
}

export function openBrowserPrintWindow(html: string): boolean {
  if (typeof window === "undefined") return false;
  const printWindow = window.open("", "_blank", "width=390,height=560");
  if (!printWindow) {
    return false;
  }
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  return true;
}

export function showManualReprintToast(
  message: string,
  kitchenHtml: string,
  billingHtml: string,
  options?: { showKitchen?: boolean; showBilling?: boolean }
) {
  const showKitchen = options?.showKitchen !== false;
  const showBilling = options?.showBilling !== false;

  toast.custom(
    (t) =>
      React.createElement(
        "div",
        {
          className:
            "max-w-md w-full bg-[#1E1B16] text-white border border-amber-500/40 shadow-2xl rounded-2xl p-4 pointer-events-auto flex flex-col gap-3",
        },
        React.createElement(
          "div",
          { className: "flex items-start justify-between gap-2" },
          React.createElement(
            "div",
            { className: "text-xs sm:text-sm font-bold text-amber-300 leading-snug" },
            message
          ),
          React.createElement(
            "button",
            {
              onClick: () => toast.dismiss(t.id),
              className: "text-gray-400 hover:text-white text-xs font-bold px-1.5 py-0.5",
            },
            "✕"
          )
        ),
        React.createElement(
          "div",
          { className: "flex flex-wrap gap-2" },
          showKitchen
            ? React.createElement(
                "button",
                {
                  onClick: () => {
                    const ok = openBrowserPrintWindow(kitchenHtml);
                    if (!ok) toast.error("Please allow browser popups to print Kitchen KOT");
                  },
                  className:
                    "flex-1 min-w-[140px] py-2 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition cursor-pointer",
                },
                "🖨️ Reprint Kitchen KOT"
              )
            : null,
          showBilling
            ? React.createElement(
                "button",
                {
                  onClick: () => {
                    const ok = openBrowserPrintWindow(billingHtml);
                    if (!ok) toast.error("Please allow browser popups to print Billing KOT");
                  },
                  className:
                    "flex-1 min-w-[140px] py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition cursor-pointer",
                },
                "🧾 Reprint Billing KOT"
              )
            : null
        )
      ),
    { duration: 9000 }
  );
}

/**
 * Dispatches split KOT printing into two independent jobs:
 * - Job 1 (target: "KITCHEN") -> routed to kitchenPrinter via QZ Tray WSS 8181 (no prices)
 * - Job 2 (target: "BILLING") -> routed to billingPrinter via QZ Tray WSS 8181 (with unit prices & subtotal)
 */
export async function dispatchSplitKotPrint(
  payload: KotPayload,
  options?: { targets?: ("KITCHEN" | "BILLING")[] }
): Promise<{ kitchenOk: boolean; billingOk: boolean }> {
  const settings = loadPrinterSettings();
  const targets = options?.targets || ["KITCHEN", "BILLING"];
  const runKitchen = targets.includes("KITCHEN");
  const runBilling = targets.includes("BILLING");

  const kitchenHtml = buildKitchenKotHtml(payload);
  const billingHtml = buildBillingKotHtml(payload);

  if (settings.silentBridgeEnabled) {
    const jobs: Promise<void>[] = [];
    const jobNames: ("KITCHEN" | "BILLING")[] = [];

    if (runKitchen) {
      jobNames.push("KITCHEN");
      jobs.push(printViaQZTray(settings.kitchenPrinter, buildKitchenEscPosText(payload)));
    }

    if (runBilling) {
      jobNames.push("BILLING");
      jobs.push(printViaQZTray(settings.billingPrinter, buildBillingEscPosText(payload)));
    }

    const results = await Promise.allSettled(jobs);
    let kitchenOk = !runKitchen;
    let billingOk = !runBilling;
    const failedLabels: string[] = [];

    results.forEach((res, idx) => {
      const target = jobNames[idx];
      if (res.status === "fulfilled") {
        if (target === "KITCHEN") kitchenOk = true;
        if (target === "BILLING") billingOk = true;
      } else {
        failedLabels.push(
          target === "KITCHEN"
            ? `Kitchen (${settings.kitchenPrinter})`
            : `Billing (${settings.billingPrinter})`
        );
      }
    });

    if (failedLabels.length > 0) {
      showManualReprintToast(
        `QZ Tray unreachable or failed for ${failedLabels.join(" & ")}. Use manual reprint below:`,
        kitchenHtml,
        billingHtml,
        { showKitchen: !kitchenOk || runKitchen, showBilling: !billingOk || runBilling }
      );
    } else {
      toast.success(
        runKitchen && runBilling
          ? `Sent silently via QZ Tray to ${settings.kitchenPrinter} & ${settings.billingPrinter}`
          : `Sent silently via QZ Tray to ${runKitchen ? settings.kitchenPrinter : settings.billingPrinter}`,
        { icon: "🖨️", duration: 2500 }
      );
    }

    return { kitchenOk, billingOk };
  }

  // Standard browser window.print() fallback mode
  let kitchenOk = !runKitchen;
  let billingOk = !runBilling;

  if (runKitchen) {
    kitchenOk = openBrowserPrintWindow(kitchenHtml);
  }

  if (runBilling) {
    if (runKitchen) {
      billingOk = openBrowserPrintWindow(billingHtml);
      if (!billingOk) {
        showManualReprintToast(
          "Kitchen KOT opened. Click below to print the Billing Counter KOT copy:",
          kitchenHtml,
          billingHtml,
          { showKitchen: true, showBilling: true }
        );
      }
    } else {
      billingOk = openBrowserPrintWindow(billingHtml);
      if (!billingOk) {
        toast.error("Please allow popups to print Billing KOT");
      }
    }
  } else if (runKitchen && !kitchenOk) {
    toast.error("Please allow popups to print Kitchen KOT");
  }

  return { kitchenOk, billingOk };
}

export async function sendTestPrint(
  target: "KITCHEN" | "BILLING",
  settingsOverride?: PrinterSettings
): Promise<boolean> {
  const settings = settingsOverride ? savePrinterSettings(settingsOverride) : loadPrinterSettings();
  const samplePayload: KotPayload = {
    orderNumber: "TEST-01",
    tableNumber: "1",
    captain: "Setup Test",
    notes: "Test Print — Check 80mm Alignment",
    timestamp: new Date().toISOString(),
    items: [
      { name: "Classic Paneer Tikka", qty: 1, price: 250 },
      { name: "Butter Naan", qty: 2, price: 70 },
    ],
  };

  const kitchenHtml = buildKitchenKotHtml(samplePayload);
  const billingHtml = buildBillingKotHtml(samplePayload);
  const html = target === "KITCHEN" ? kitchenHtml : billingHtml;
  const rawText =
    target === "KITCHEN" ? buildKitchenEscPosText(samplePayload) : buildBillingEscPosText(samplePayload);
  const printer = target === "KITCHEN" ? settings.kitchenPrinter : settings.billingPrinter;

  if (settings.silentBridgeEnabled) {
    try {
      await printViaQZTray(printer, rawText);
      toast.success(`Test print sent via QZ Tray to ${printer}`, { icon: "✅" });
      return true;
    } catch {
      showManualReprintToast(
        `QZ Tray failed for ${printer} (WSS 8181). Test with browser print:`,
        kitchenHtml,
        billingHtml,
        { showKitchen: target === "KITCHEN", showBilling: target === "BILLING" }
      );
      return false;
    }
  } else {
    const ok = openBrowserPrintWindow(html);
    if (!ok) {
      toast.error("Please allow popups to preview Test Print");
    }
    return ok;
  }
}
