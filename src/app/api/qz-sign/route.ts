import { createSign } from "crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const { toSign } = await request.json();

    if (typeof toSign !== "string" || !toSign) {
      return NextResponse.json(
        { error: "A non-empty toSign string is required" },
        { status: 400 },
      );
    }

    const privateKey = process.env.QZ_PRIVATE_KEY?.replace(/\\n/g, "\n");
    if (!privateKey) {
      return NextResponse.json(
        { error: "QZ_PRIVATE_KEY is not configured" },
        { status: 500 },
      );
    }

    const signer = createSign("RSA-SHA512");
    signer.update(toSign);
    const signature = signer.sign(privateKey, "base64");

    return NextResponse.json({ signature });
  } catch (error) {
    console.error("QZ signing failed:", error);
    return NextResponse.json(
      { error: "QZ signing failed" },
      { status: 500 },
    );
  }
}
