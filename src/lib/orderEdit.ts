"use client";
// Cancel an item / reduce its quantity on an open order (asks for a reason; audited on the server).
export async function editOrderItem(
  orderId: number, itemId: string, itemName: string, currentQty: number, mode: 'minus' | 'cancel'
): Promise<{ ok: boolean; message: string }> {
  const reason = window.prompt(
    mode === 'cancel'
      ? `Cancel "${itemName}" (x${currentQty})?\nReason (e.g. guest changed mind, wrong item, out of stock):`
      : `Reduce "${itemName}" from ${currentQty} to ${currentQty - 1}?\nReason:`
  );
  if (!reason || reason.trim().length < 2) return { ok: false, message: 'Cancelled — a reason is required.' };
  try {
    const res = await fetch('/api/orders/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderIds: [orderId],
        editItem: { itemId, newQty: mode === 'cancel' ? 0 : currentQty - 1 },
        reason: reason.trim(),
      }),
    });
    const j = await res.json();
    return { ok: !!j.success, message: j.message || (j.success ? 'Done' : 'Failed') };
  } catch {
    return { ok: false, message: 'No connection. Try again.' };
  }
}
