export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const body = await request.json();
  const q = request.nextUrl.searchParams.get('q');
  const token = request.headers.get('x-token');
  return Response.json({ body, q, token, params });
}
