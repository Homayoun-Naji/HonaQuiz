import { NextResponse } from "next/server";
import { getQuestionImageAssetByFilename } from "@/lib/image-assets-server";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename } = await context.params;
    const asset = await getQuestionImageAssetByFilename(filename);
    if (!asset) {
      return NextResponse.json({ ok: false, error: "Image not found" }, { status: 404 });
    }

    return new NextResponse(new Uint8Array(asset.data), {
      status: 200,
      headers: {
        "Content-Type": asset.mimeType,
        "Content-Length": String(asset.data.byteLength),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        ETag: `"${asset.sha256}"`,
      },
    });
  } catch {
    return NextResponse.json({ ok: false, error: "Server error" }, { status: 500 });
  }
}
