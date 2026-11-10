import { NextRequest, NextResponse } from "next/server";

export const runtime = "edge";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const name = searchParams.get("name");

  if (!name) {
    return NextResponse.json(
      {
        category: "trademark",
        query: "",
        status: "unverified",
        confidence: null,
        details: { searchUrl: null, note: "" },
        disclaimer: "Not legal advice. Automated screening unavailable for this category.",
        error: "Missing required query parameter 'name'",
      },
      { status: 400 }
    );
  }

  const normalizedName = name.toLowerCase().replace(/[^a-z0-9- ]/g, "");

  if (!normalizedName) {
    return NextResponse.json(
      {
        category: "trademark",
        query: name,
        status: "unverified",
        confidence: null,
        details: { searchUrl: null, note: "" },
        disclaimer: "Not legal advice. Automated screening unavailable for this category.",
        error: "Invalid query name after normalization",
      },
      { status: 400 }
    );
  }

  if (normalizedName.length > 63) {
    return NextResponse.json(
      {
        category: "trademark",
        query: normalizedName,
        status: "unverified",
        confidence: null,
        details: { searchUrl: null, note: "" },
        disclaimer: "Not legal advice. Automated screening unavailable for this category.",
        error: "Query name exceeds maximum length of 63 characters",
        errorCode: "NAME_TOO_LONG",
      },
      { status: 400 }
    );
  }

  return NextResponse.json({
    category: "trademark",
    query: normalizedName,
    status: "manual_check_required",
    confidence: null,
    details: {
      searchUrl: `https://tmsearch.uspto.gov/search/search-results?keyword=${encodeURIComponent(normalizedName)}`,
      note: "USPTO's search cannot be reliably automated. Click through to check directly."
    },
    disclaimer: "Not legal advice. Automated screening unavailable for this category.",
    error: null
  });
}
