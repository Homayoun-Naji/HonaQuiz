import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth";
import { MAX_UPLOAD_IMAGE_BYTES } from "@/lib/image-assets";
import { saveQuestionImageAsset } from "@/lib/image-assets-server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!file || typeof file === "string") {
      return NextResponse.json(
        { ok: false, error: "فایل تصویر ارسال نشده است." },
        { status: 400 }
      );
    }

    if (file.size === 0) {
      return NextResponse.json(
        { ok: false, error: "فایل تصویر خالی است." },
        { status: 400 }
      );
    }

    if (file.size > MAX_UPLOAD_IMAGE_BYTES) {
      return NextResponse.json(
        { ok: false, error: "حجم تصویر نباید بیش از ۴ مگابایت باشد." },
        { status: 413 }
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const saved = await saveQuestionImageAsset(bytes);
    if (!saved.ok) {
      return NextResponse.json(
        { ok: false, error: saved.error },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        image: {
          src: saved.asset.src,
          width: saved.asset.width,
          height: saved.asset.height,
          mimeType: saved.asset.mimeType,
          sizeBytes: saved.asset.sizeBytes,
        },
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در بارگذاری فایل تصویر." },
      { status: 500 }
    );
  }
}
