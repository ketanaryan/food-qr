import QRCode from 'qrcode';

export const runtime = 'nodejs';

// Local QR generator (no third-party service). Only UPI pay links are encoded, so it can't be
// abused as a general-purpose QR service.
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const data = searchParams.get('data') || '';
  const size = Math.min(600, Math.max(80, parseInt(searchParams.get('size') || '200', 10) || 200));
  if (!/^upi:\/\/pay\?/.test(data) || data.length > 400) {
    return new Response('Bad QR data', { status: 400 });
  }
  const png = await QRCode.toBuffer(data, { type: 'png', width: size, margin: 2, errorCorrectionLevel: 'M' });
  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=86400, immutable',
    },
  });
}
