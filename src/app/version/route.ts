export const dynamic = 'force-dynamic'

export function GET() {
  // Baked into the same image as the Next deployment ID, not a mutable runtime setting.
  const version = process.env.NEXT_PUBLIC_HHC_RELEASE_ID
  const headers = {'Cache-Control': 'private, no-store'}
  if (!version || !/^[a-f0-9]{40}$/.test(version)) return new Response(null, {status: 404, headers})
  return Response.json({version}, {headers})
}
