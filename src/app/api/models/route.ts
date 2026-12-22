import { NextResponse } from "next/server";
import { getCatalog } from "@/lib/models";

export async function GET() {
  return NextResponse.json(await getCatalog());
}
