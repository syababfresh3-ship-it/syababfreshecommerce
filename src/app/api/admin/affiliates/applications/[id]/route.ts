import { NextResponse } from 'next/server'

// 17 Dis 2026: daftar sendiri di /affiliate/join; laluan permohonan lama ditamatkan.
// Fail dikekalkan supaya URL lama balas 410 Gone (bukan 404) — tiada UI yang memanggilnya lagi.
export async function PATCH() {
  return NextResponse.json({ error: 'This endpoint has been retired. Join at /affiliate/join.' }, { status: 410 })
}
